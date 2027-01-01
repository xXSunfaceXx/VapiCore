import type { WebContents } from "electron";
import {
  labelPrintJobSchema,
  labelPrintPaper,
  type LabelPrintJob
} from "../../shared/application/label-templates";
import { writePrivateFileAtomic } from "../private-files";
import { ExchangeError } from "./exchange-error";
import { exportPath } from "./exchange-files";
import { createLabelPdf } from "./label-pdf";
import { linuxPrint, type LabelDialog } from "./label-print-linux";
import { parseInput, ProfileServiceError, type ProfileCommandContext } from "./profile-command-context";

export type LabelPdfPicker = (
  owner: number,
  suggestion: { title: string; name: string }
) => Promise<string | null>;

function printWithDialog(sender: WebContents, job: LabelPrintJob) {
  const { width, height } = labelPrintPaper(job);
  const microns = { width: Math.round(width * 1000), height: Math.round(height * 1000) };
  return new Promise<boolean>((resolve, reject) => {
    const closed = () => reject(new ExchangeError("EXCHANGE_EXPIRED"));
    sender.once("destroyed", closed);
    try {
      sender.print(
        {
          silent: false,
          pageSize: microns,
          scaleFactor: 100,
          printBackground: true,
          margins: { marginType: "none" },
          // Each requested label already has its own sheet.
          copies: 1,
          pagesPerSheet: 1
        },
        (success, reason) => {
          sender.removeListener("destroyed", closed);
          if (success) resolve(true);
          else if (/^print job cancell?ed$/i.test(reason)) resolve(false);
          else if (
            /^(No printers available on the network|Failed to enumerate printers|Invalid deviceName provided)$/i.test(
              reason
            )
          )
            reject(new ProfileServiceError("LABEL_PRINTER_UNAVAILABLE"));
          else if (/^Invalid printer settings$/i.test(reason))
            reject(new ProfileServiceError("LABEL_PRINT_FORMAT"));
          else reject(new ProfileServiceError("LABEL_PRINT_FAILED"));
        }
      );
    } catch {
      sender.removeListener("destroyed", closed);
      reject(new ProfileServiceError("LABEL_PRINT_FAILED"));
    }
  });
}

async function renderPdf(sender: WebContents, job: LabelPrintJob) {
  try {
    const proof = { ...job, mode: "pdf" } as const;
    const { width, height } = labelPrintPaper(proof);
    const sourcePdf = await sender.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      pageSize: { width: width / 25.4, height: height / 25.4 },
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      scale: 1
    });
    return await createLabelPdf(sourcePdf, proof);
  } catch {
    throw new ProfileServiceError("LABEL_PRINT_FAILED");
  }
}

export function createLabelPrintService(
  deps: ProfileCommandContext & {
    directory: string;
    epoch: () => number;
    saveTitle: () => string;
    pickPdf?: LabelPdfPicker;
    linuxDialog?: LabelDialog;
  }
) {
  let busy = false;
  return async (sender: WebContents, input: unknown, current: () => boolean) => {
    const job = parseInput(labelPrintJobSchema, input);
    if (busy) throw new ExchangeError("EXCHANGE_BUSY");
    busy = true;
    try {
      const source = await deps.run(() => {
        if (!current()) throw new ExchangeError("EXCHANGE_EXPIRED");
        return {
          db: deps.requireDatabase(),
          epoch: deps.epoch(),
          title: job.mode === "pdf" ? deps.saveTitle() : ""
        };
      });
      const ensureCurrent = () => {
        if (!current() || source.epoch !== deps.epoch() || source.db !== deps.requireDatabase())
          throw new ExchangeError("EXCHANGE_EXPIRED");
      };
      const dialog = job.mode === "printer" ? deps.linuxDialog : undefined;
      if (job.mode === "printer" && !dialog) return await printWithDialog(sender, job);
      const writePdf = (file: string, bytes: Buffer, selected?: string) =>
        deps.run(async () => {
          ensureCurrent();
          const destination = exportPath(file, "pdf", deps.directory);
          if (selected && destination !== selected) throw new ExchangeError("EXCHANGE_EXPIRED");
          await writePrivateFileAtomic(destination, bytes);
          return true;
        });
      // Neither the system dialog nor rendering may hold the profile queue.
      if (dialog) {
        const bytes = await renderPdf(sender, job);
        await deps.run(ensureCurrent);
        const result = await linuxPrint(dialog, sender, job.width, job.height, bytes, () =>
          deps.run(ensureCurrent)
        );
        if (typeof result === "boolean") return result;
        return await writePdf(result, bytes);
      }
      if (!deps.pickPdf) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
      const target = await deps.pickPdf(sender.id, {
        title: source.title,
        name: `VapiCore-${job.width}x${job.height}-mm.pdf`
      });
      if (target === null) return false;
      const selected = await deps.run(() => {
        ensureCurrent();
        return exportPath(target, "pdf", deps.directory);
      });
      return await writePdf(target, await renderPdf(sender, job), selected);
    } finally {
      busy = false;
    }
  };
}
