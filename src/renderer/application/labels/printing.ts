import { createSignal, onCleanup } from "solid-js";
import { labelPrintPaper, type LabelPrintJob } from "../../../shared/application/label-templates";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { LabelKey } from "./text";
import type { LabelEditor } from "./editor";
import type { draw } from "./draw";

export function printCopies(svg: SVGSVGElement, copies: number) {
  const master = svg.cloneNode(true) as SVGSVGElement;
  master.querySelectorAll(".ui").forEach((node) => node.remove());
  const sheets = document.createDocumentFragment();
  for (let n = 0; n < copies; n++) {
    const sheet = master.cloneNode(true) as SVGSVGElement;
    for (const filter of sheet.querySelectorAll("filter")) {
      filter.id = "label-page-" + n + "-" + filter.id;
      filter.parentElement?.querySelector("image")?.setAttribute("filter", "url(#" + filter.id + ")");
    }
    sheets.append(sheet);
  }
  return sheets;
}

export function setupPrint(
  editor: LabelEditor,
  output: () => ReturnType<typeof draw>,
  blocked: () => boolean,
  bridge: Pick<ProfileBridge, "printLabels">,
  notice: (message: LabelKey) => void
) {
  const [pending, setPending] = createSignal(false);
  let disposed = false;
  const sheets = document.createElement("div");
  const style = document.createElement("style");
  sheets.className = "label-print-sheets";
  const done = () => {
    sheets.remove();
    style.remove();
    setPending(false);
  };
  const ready = () => !disposed && !pending() && !blocked() && editor.visible().length > 0 && !output().issue;
  async function print(action: "printer" | "test" | "pdf" = "printer") {
    if (disposed || pending() || blocked()) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.closest(".label-measure")) active.blur();
    editor.endEdit();
    if (!ready()) return;
    const { width, height } = editor.layout();
    const job: LabelPrintJob = {
      mode: action === "pdf" ? "pdf" : "printer",
      width,
      height,
      copies: action === "test" ? 1 : editor.copies()
    };
    // The Linux print dialog and direct export both use the same vector proof.
    const proof = job.mode === "pdf" || window.vapiDesktop?.labelPrintUsesPdf;
    const paper = labelPrintPaper(proof ? { ...job, mode: "pdf" } : job);
    setPending(true);
    try {
      style.textContent = "@page {size:" + paper.width + "mm " + paper.height + "mm;margin:0}";
      sheets.replaceChildren(printCopies(output().svg, proof ? 1 : job.copies));
      document.head.append(style);
      document.body.append(sheets);
      const icons = new Set(Array.from(sheets.querySelectorAll("image"), (image) => image.href.baseVal));
      await Promise.all([
        document.fonts.ready,
        ...Array.from(icons, (src) => {
          const icon = new Image();
          icon.src = src;
          return icon.decode();
        })
      ]);
      if (disposed) return;
      const result = await bridge.printLabels(job);
      if (disposed) return;
      if (!result.ok) {
        if (result.error.code === "LABEL_PRINT_FORMAT") notice("printFormat");
        else if (result.error.code === "LABEL_PRINTER_UNAVAILABLE") notice("printUnavailable");
        else notice(job.mode === "pdf" ? "pdfError" : "printError");
      } else if (result.value && job.mode === "pdf") notice("pdfSaved");
    } catch {
      if (!disposed) notice(job.mode === "pdf" ? "pdfError" : "printError");
    } finally {
      done();
    }
  }
  function shortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
      e.preventDefault();
      if (!e.repeat) void print();
    }
  }
  window.addEventListener("keydown", shortcut);
  onCleanup(() => {
    disposed = true;
    window.removeEventListener("keydown", shortcut);
    done();
  });
  return { print, ready, pending };
}
