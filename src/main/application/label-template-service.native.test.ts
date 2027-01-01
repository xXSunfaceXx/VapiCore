import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IpcMain, IpcMainInvokeEvent, WebContents } from "electron";
import { expect, it, onTestFinished, vi } from "vitest";
import type { LabelTemplate, LabelTemplateCommand } from "../../shared/application/label-templates";
import type { WorkspacePage } from "../../shared/application/workspace-window-contract";
import type { LabelPdfPicker } from "./label-print-service";
import type { LabelDialog } from "./label-print-linux";
import {
  createProfileBridge,
  profileChannel,
  type ProfileResult
} from "../../shared/application/profile-bridge";
import { openSqliteDatabase } from "../sqlite-driver";
import { TrustedSenderRegistry } from "../trusted-ipc";
import { registerProfileIpc } from "./profile-ipc";
import { createProfileService, PROFILE_DATABASE_FILENAME } from "./profile-service";

const template: LabelTemplate = {
  title: "Pêche",
  ml: 30,
  width: 70.5,
  height: 35,
  color: "#ff3400",
  items: [
    { id: "name", k: "name", size: 9, x: 1, y: 2 },
    { id: "text", k: "frei", size: 10, x: 3, y: 6, text: "private synthetic note" },
    { id: "code", k: "qr", size: 22, x: 40, y: 8, payload: "private synthetic link" },
    {
      id: "fruit",
      k: "symbol",
      size: 7,
      x: 1,
      y: 21,
      icon: "category-icons/vapimoji/fruechte/apfel-gruen.svg"
    }
  ]
};
const save = (revision: string, item = template, overwrite = false): LabelTemplateCommand => ({
  revision,
  operationId: randomUUID(),
  change: { kind: "save", template: item, overwrite }
});
async function value<T>(call: Promise<ProfileResult<T>>) {
  const response = await call;
  if (!response.ok) throw new Error(response.error.code);
  return response.value;
}

// Replace only the Electron transport. The preload bridge, IPC validators, service
// queue, database and backup/restore paths all run as in the application.
async function fixture(linuxLabelDialog?: LabelDialog) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vapicore-labels-")));
  const profileDirectory = path.join(root, "profile");
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const documentUrl = "file:///app/dist/renderer/index.html";
  const print = vi.fn<WebContents["print"]>();
  const printToPDF = vi.fn<WebContents["printToPDF"]>();
  const pickLabelPdf = vi.fn<LabelPdfPicker>().mockResolvedValue(null);
  const scope = vi.fn<() => WorkspacePage | null>().mockReturnValue(null);
  const sender = Object.assign(new EventEmitter(), {
    id: 7,
    mainFrame: { url: documentUrl },
    isDestroyed: () => false,
    print,
    printToPDF
  }) as unknown as WebContents;
  const event = { sender, senderFrame: sender.mainFrame } as IpcMainInvokeEvent;
  const registry = new TrustedSenderRegistry();
  registry.trackWebContents(sender, "main");
  function open() {
    const service = createProfileService({ profileDirectory, pickLabelPdf, linuxLabelDialog });
    const handlers = new Map<string, Parameters<IpcMain["handle"]>[1]>();
    const dispose = registerProfileIpc({
      documentUrl,
      registry,
      service,
      draftScope: scope,
      ipcMain: {
        handle: (channel, handler) => handlers.set(channel, handler),
        removeHandler: (channel) => handlers.delete(channel)
      }
    });
    const invoke = async (channel: string, input: unknown) => handlers.get(channel)!(event, input);
    return {
      bridge: createProfileBridge(invoke),
      invoke,
      close: async () => {
        dispose();
        await service.close();
      }
    };
  }
  let session = open();
  onTestFinished(() => session.close());
  await value(
    session.bridge.setup({
      language: "de",
      theme: "dark",
      protection: { mode: "plain" },
      networkEnabled: false,
      inventoryAutomationEnabled: false,
      packageManagementEnabled: false,
      recipePackageManagementEnabled: false,
      statisticsEnabled: false,
      totpSetupAfterSetup: false
    })
  );
  return {
    ...session,
    print,
    printToPDF,
    pickLabelPdf,
    scope,
    root,
    profileDirectory,
    restart: async () => {
      await session.close();
      session = open();
      await value(session.bridge.getStatus());
      return session.bridge;
    },
    receipts() {
      const db = openSqliteDatabase(path.join(profileDirectory, PROFILE_DATABASE_FILENAME), {
        readonly: true,
        fileMustExist: true
      });
      try {
        return db
          .prepare("SELECT value_json FROM app_state WHERE key LIKE 'mutation-receipt:label-templates:%'")
          .pluck()
          .all()
          .map((row) => JSON.parse(String(row)));
      } finally {
        db.close();
      }
    }
  };
}

const job = { mode: "pdf", width: 77.5, height: 42, copies: 2 } as const;

it("keeps paths, print options and other detached pages out of the label print command", async () => {
  const { bridge, invoke, print, printToPDF, pickLabelPdf, scope } = await fixture();
  for (const fields of [
    { height: 0 },
    { width: 211 },
    { width: NaN },
    { copies: 100 },
    { copies: 0.1 },
    { path: "other.pdf" },
    { silent: true },
    { owner: 5 },
    { html: "<h1>" },
    { mode: "direct" }
  ]) {
    const input = { ...job, ...fields } as typeof job;
    const rejected = { ok: false, error: { code: "INVALID_INPUT" } };
    expect(await bridge.printLabels(input)).toEqual(rejected);
    expect(await invoke(profileChannel("printLabels"), input)).toEqual(rejected);
  }
  scope.mockReturnValue("ingredients");
  expect(await bridge.printLabels(job)).toEqual({ ok: false, error: { code: "IPC_DENIED" } });
  expect(print).not.toHaveBeenCalled();
  expect(printToPDF).not.toHaveBeenCalled();
  expect(pickLabelPdf).not.toHaveBeenCalled();
});

it("requests custom paper in microns and never retries a cancelled or rejected print on default paper", async () => {
  const { bridge, print, pickLabelPdf } = await fixture();
  const command = { ...job, mode: "printer" } as const;
  print.mockImplementationOnce((_, done) => done!(false, "Print job canceled"));
  expect(await value(bridge.printLabels(command))).toBe(false);
  expect(print.mock.calls[0]?.[0]).toMatchObject({
    silent: false,
    copies: 1,
    pagesPerSheet: 1,
    scaleFactor: 100,
    pageSize: { width: 77500, height: 42000 },
    margins: { marginType: "none" }
  });
  for (const [reason, code] of [
    ["Invalid printer settings", "LABEL_PRINT_FORMAT"],
    ["No printers available on the network", "LABEL_PRINTER_UNAVAILABLE"],
    ["Failed to enumerate printers", "LABEL_PRINTER_UNAVAILABLE"],
    ["Print job failed", "LABEL_PRINT_FAILED"]
  ] as const) {
    print.mockImplementationOnce((_, done) => done!(false, reason));
    expect(await bridge.printLabels(command)).toEqual({ ok: false, error: { code } });
  }
  print.mockImplementationOnce((_, done) => done!(true, ""));
  expect(await value(bridge.printLabels(command))).toBe(true);
  expect(print).toHaveBeenCalledTimes(6);
  expect(pickLabelPdf).not.toHaveBeenCalled();
});

it("rechecks the session before sending any bytes to a confirmed printer and protects the profile on file output", async () => {
  const open = vi.fn<LabelDialog>();
  const { bridge, print, pickLabelPdf, printToPDF, profileDirectory, scope } = await fixture(open);
  const { PDFDocument } = await import("pdf-lib");
  const proof = await PDFDocument.create();
  proof.addPage([(78.5 * 72) / 25.4, (43 * 72) / 25.4]).drawText("Test");
  printToPDF.mockResolvedValue(Buffer.from(await proof.save()));
  const command = { ...job, mode: "printer" } as const;
  const dialog = () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      kill: vi.fn(),
      exitCode: null
    });
    open.mockReturnValueOnce(child as unknown as ReturnType<LabelDialog>);
    return child;
  };
  const printer = dialog();
  const first = bridge.printLabels(command);
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith(7, 77500, 42000));
  expect(await bridge.printLabels(command)).toEqual({ ok: false, error: { code: "EXCHANGE_BUSY" } });
  printer.stdout.write("PR");
  scope.mockReturnValue("ingredients");
  printer.stdout.write("INT\n");
  expect(await first).toEqual({ ok: false, error: { code: "EXCHANGE_EXPIRED" } });
  expect(printer.kill).toHaveBeenCalledOnce();
  expect(printer.stdin.readableLength).toBe(0);
  printer.emit("close", null);

  scope.mockReturnValue("labels");
  const file = dialog();
  const second = bridge.printLabels(command);
  await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
  const target = path.join(profileDirectory, "private.pdf");
  file.stdout.write("FILE\n" + target);
  file.emit("close", 0);
  expect(await second).toEqual({ ok: false, error: { code: "EXCHANGE_EXPORT_FAILED" } });
  expect(fs.existsSync(target)).toBe(false);
  expect(file.stdin.readableLength).toBe(0);
  expect(print).not.toHaveBeenCalled();
  expect(pickLabelPdf).not.toHaveBeenCalled();
});

it("rejects A4 and extra pages without replacing an existing PDF", async () => {
  const { bridge, pickLabelPdf, printToPDF, root } = await fixture();
  const { PDFDocument } = await import("pdf-lib");
  const file = path.join(root, "unchanged.pdf");
  fs.writeFileSync(file, "existing");
  pickLabelPdf.mockResolvedValue(file);
  for (const pages of [1, 2]) {
    const proof = await PDFDocument.create();
    for (let n = 0; n < pages; n++) {
      proof.addPage(pages === 1 ? [595, 842] : [(78.5 * 72) / 25.4, (43 * 72) / 25.4]).drawText("Test");
    }
    printToPDF.mockResolvedValueOnce(Buffer.from(await proof.save()));
    expect((await bridge.printLabels(job)).ok).toBe(false);
    expect(fs.readFileSync(file, "utf8")).toBe("existing");
  }
});

it("exports from the calling label window and rechecks its ownership before publishing the PDF", async () => {
  const { bridge, pickLabelPdf, printToPDF, scope, root, profileDirectory } = await fixture();
  scope.mockReturnValue("labels");
  const file = path.join(root, "chosen.pdf");
  expect(await value(bridge.printLabels(job))).toBe(false);
  expect(pickLabelPdf).toHaveBeenCalledWith(7, {
    name: "VapiCore-77.5x42-mm.pdf",
    title: "Etikett als PDF speichern"
  });
  pickLabelPdf.mockResolvedValueOnce(path.join(profileDirectory, "unsafe.pdf"));
  expect(await bridge.printLabels(job)).toEqual({ ok: false, error: { code: "EXCHANGE_EXPORT_FAILED" } });
  expect(printToPDF).not.toHaveBeenCalled();

  const { PDFDocument } = await import("pdf-lib");
  const proof = await PDFDocument.create();
  proof.addPage([(78.5 * 72) / 25.4, (43 * 72) / 25.4]).drawText("Test", { x: 2, y: 30 });
  const bytes = Buffer.from(await proof.save());
  pickLabelPdf.mockResolvedValue(file);
  printToPDF.mockImplementationOnce(async () => {
    scope.mockReturnValue("ingredients");
    return bytes;
  });
  expect(await bridge.printLabels(job)).toEqual({ ok: false, error: { code: "EXCHANGE_EXPIRED" } });
  expect(fs.existsSync(file)).toBe(false);

  scope.mockReturnValue("labels");
  printToPDF.mockResolvedValue(bytes);
  expect(await value(bridge.printLabels(job))).toBe(true);
  expect(printToPDF.mock.calls[1]?.[0]).toMatchObject({
    preferCSSPageSize: true,
    pageSize: { width: 78.5 / 25.4, height: 43 / 25.4 },
    scale: 1
  });
  const pdf = await PDFDocument.load(fs.readFileSync(file));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo((77.5 * 72) / 25.4);
});

it("keeps a second job out of the picker and rejects an old selection after restoring a profile", async () => {
  const { bridge, pickLabelPdf, printToPDF, root } = await fixture();
  const [backup] = (await value(bridge.createBackup({ operationId: randomUUID() }))).entries;
  const operationId = randomUUID();
  const target = path.join(root, "expired.pdf");
  let release!: (name: string) => void;
  pickLabelPdf.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  const pending = bridge.printLabels(job);
  await vi.waitFor(() => expect(pickLabelPdf).toHaveBeenCalledOnce());
  expect(await bridge.printLabels(job)).toEqual({ ok: false, error: { code: "EXCHANGE_BUSY" } });
  await value(
    bridge.restoreBackup({
      operationId,
      backupId: backup!.id,
      expectedRevision: backup!.revision,
      confirmed: true
    })
  );
  await value(bridge.completeBackupRestore({ operationId }));
  release(target);
  expect(await pending).toEqual({ ok: false, error: { code: "EXCHANGE_EXPIRED" } });
  expect(printToPDF).not.toHaveBeenCalled();
  expect(fs.existsSync(target)).toBe(false);
});

it("saves, checks names and revisions, and replays receipts after restart without restoring deleted content", async () => {
  const { bridge, restart, receipts } = await fixture();
  const initial = await value(bridge.getLabelTemplates());
  expect(initial.templates).toEqual([]);
  const create = save(initial.revision);
  const first = await value(bridge.changeLabelTemplate(create));
  expect(first.templates).toEqual([template]);
  expect(first.revision).not.toBe(initial.revision);
  const conflict = { ok: false, error: { code: "WRITE_CONFLICT" } };
  const copy = { ...template, title: "Another" };
  expect(await bridge.changeLabelTemplate(save(initial.revision, copy))).toEqual(conflict);
  const equivalent = { ...template, title: " PÊCHE ".normalize("NFD") };
  expect(await bridge.changeLabelTemplate(save(first.revision, equivalent))).toEqual(conflict);
  expect(await bridge.changeLabelTemplate(save(first.revision, copy, true))).toEqual(conflict);
  const edited = { ...template, height: 37 };
  const update = save(first.revision, edited, true);
  const updated = await value(bridge.changeLabelTemplate(update));
  expect(updated.templates).toEqual([edited]);
  expect(await value(bridge.changeLabelTemplate(create))).toEqual(updated);
  expect(
    (await bridge.changeLabelTemplate({ ...save(updated.revision, copy), operationId: create.operationId }))
      .ok
  ).toBe(false);
  const stored = await value(bridge.changeLabelTemplate(save(updated.revision, copy)));
  const reopened = await restart();
  expect(await value(reopened.getLabelTemplates())).toEqual(stored);
  const remove: LabelTemplateCommand = {
    operationId: randomUUID(),
    revision: stored.revision,
    change: { kind: "delete", title: template.title }
  };
  const deleted = await value(reopened.changeLabelTemplate(remove));
  expect(deleted.templates).toEqual([copy]);
  expect(await value(reopened.changeLabelTemplate(update))).toEqual(deleted);
  expect(await value(reopened.changeLabelTemplate(remove))).toEqual(deleted);
  const logs = receipts();
  expect(logs).toHaveLength(4);
  for (const entry of logs)
    expect(entry).toEqual({ fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), result: true });
});

it("restores a template and its original receipt from the managed database backup", async () => {
  const { bridge } = await fixture();
  const command = save((await value(bridge.getLabelTemplates())).revision);
  const saved = await value(bridge.changeLabelTemplate(command));
  const [backup] = (await value(bridge.createBackup({ operationId: randomUUID() }))).entries;
  const removed = await value(
    bridge.changeLabelTemplate({
      operationId: randomUUID(),
      revision: saved.revision,
      change: { kind: "delete", title: template.title }
    })
  );
  expect(removed.templates).toEqual([]);
  const operationId = randomUUID();
  await value(
    bridge.restoreBackup({
      operationId,
      backupId: backup!.id,
      expectedRevision: backup!.revision,
      confirmed: true
    })
  );
  await value(bridge.completeBackupRestore({ operationId }));
  expect(await value(bridge.getLabelTemplates())).toEqual(saved);
  expect(await value(bridge.changeLabelTemplate(command))).toEqual(saved);
});

it("rejects malformed or external content in both preload and main before persisting a command", async () => {
  const { bridge, invoke, receipts } = await fixture();
  const initial = await value(bridge.getLabelTemplates());
  const [name, , , symbol] = template.items;
  for (const invalid of [
    { width: 0 },
    { height: 151 },
    { title: " " },
    { color: "url(https://example.invalid/icon.svg)" },
    { items: [name, name] },
    { items: [name, { ...name, id: "duplicate" }] },
    { items: [{ ...name, text: "not a field value" }] },
    { items: [{ ...name, payload: "text" }] },
    { items: [{ ...symbol, icon: "https://example.invalid/icon.svg" }] },
    { items: [{ ...symbol, icon: "file:///tmp/icon.svg" }] },
    { items: [{ ...symbol, icon: "../icon.svg" }] },
    { items: [{ ...symbol, icon: "data:image/svg+xml,<svg/>" }] }
  ]) {
    const command = save(initial.revision, { ...template, ...invalid } as LabelTemplate);
    const rejected = { ok: false, error: { code: "INVALID_INPUT" } };
    expect(await bridge.changeLabelTemplate(command)).toEqual(rejected);
    expect(await invoke(profileChannel("changeLabelTemplate"), command)).toEqual(rejected);
  }
  expect(receipts()).toEqual([]);
  expect(await value(bridge.getLabelTemplates())).toEqual(initial);
});
