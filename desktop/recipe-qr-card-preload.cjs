const { ipcRenderer } = require("electron");

function wrapText(context, text, width) {
  const lines = [];
  let line = "";
  for (const word of text.trim().split(/\s+/u)) {
    const candidate = line ? line + " " + word : word;
    if (context.measureText(candidate).width <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // Ordinary names stay on one line. Long words break only between visible characters.
    for (const { segment } of new Intl.Segmenter().segment(word)) {
      if (line && context.measureText(line + segment).width > width) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function paintIngredient(symbol, card) {
  const width = symbol.width;
  const inset = 31;
  const gap = 26;
  const lineHeight = 56;
  const titleHeight = 70;
  const titleFont = "700 60px system-ui, sans-serif";
  const labelFont = "500 38px system-ui, sans-serif";
  const valueFont = "650 44px system-ui, sans-serif";
  if (width !== 1024 || symbol.height !== width) throw new Error("Invalid ingredient symbol size");
  const measure = new globalThis.OffscreenCanvas(1, 1).getContext("2d");
  measure.font = titleFont;
  const title = wrapText(measure, card.name, width - 2 * inset);
  measure.font = labelFont;
  const labelWidth = Math.min(
    320,
    Math.ceil(Math.max(...card.rows.map((row) => measure.measureText(row.label).width)))
  );
  const valueLeft = inset + labelWidth + gap;
  const valueWidth = width - inset - valueLeft;
  const start = symbol.height + title.length * titleHeight + 18;
  const rows = card.rows.map((row) => {
    measure.font = labelFont;
    const labels = wrapText(measure, row.label, labelWidth);
    measure.font = valueFont;
    const values = wrapText(measure, row.value, valueWidth);
    return { labels, values, height: Math.max(labels.length, values.length) * lineHeight + 6 };
  });
  const height = start + 14 + rows.reduce((total, row) => total + row.height, 0);
  if (height > 8192) throw new Error("Invalid ingredient card height");
  const canvas = new globalThis.OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(symbol, 0, 0);
  context.textBaseline = "top";
  context.fillStyle = "#192e42";
  context.font = titleFont;
  context.textAlign = "center";
  title.forEach((line, i) => context.fillText(line, width / 2, symbol.height + i * titleHeight));
  context.fillStyle = "#cbd3da";
  context.fillRect(inset, start - 12, width - 2 * inset, 2);
  context.textAlign = "left";
  let y = start;
  for (const row of rows) {
    context.fillStyle = "#44576a";
    context.font = labelFont;
    row.labels.forEach((line, i) => context.fillText(line, inset, y + i * lineHeight));
    context.fillStyle = "#192e42";
    context.font = valueFont;
    row.values.forEach((line, i) => context.fillText(line, valueLeft, y + i * lineHeight));
    y += row.height;
  }
  return canvas;
}

async function paint(qr, card) {
  const symbol = await globalThis.createImageBitmap(new Blob([qr], { type: "image/png" }));
  try {
    if (card.rows) {
      const png = await paintIngredient(symbol, card).convertToBlob({ type: "image/png" });
      return new Uint8Array(await png.arrayBuffer());
    }
    const width = symbol.width;
    const inset = 31;
    const numberWidth = 66;
    const bodyFont = "700 32px system-ui, sans-serif";
    const titleFont = "700 48px system-ui, sans-serif";
    const measure = new globalThis.OffscreenCanvas(1, 1).getContext("2d");
    measure.font = titleFont;
    const title = wrapText(measure, card.name, width - 2 * inset);
    measure.font = bodyFont;
    let decimal = ".";
    try {
      decimal = new Intl.NumberFormat(card.language)
        .formatToParts(1.1)
        .find((part) => part.type === "decimal").value;
    } catch {
      // A custom translation can have a language identifier outside Intl's locale registry.
    }
    const formatPercent = (value) => String(value).replace(".", decimal) + " %";
    const amounts = card.lines.map((row) => formatPercent(row.percent));
    const amountWidth = Math.max(...amounts.map((value) => measure.measureText(value).width));
    const textWidth = width - 2 * inset - numberWidth - Math.ceil(amountWidth) - 28;
    const rows = card.lines.map((row) =>
      wrapText(measure, [row.manufacturer, row.name].filter(Boolean).join(" · "), textWidth)
    );
    const total = wrapText(measure, formatPercent(card.totalPercent), (width - 2 * inset) / 2);
    const totalLabel = wrapText(measure, card.totalLabel, (width - 2 * inset) / 2 - 24);
    const titleStart = symbol.height;
    const rowStart = titleStart + title.length * 56 + 12;
    const totalStart = rowStart + rows.reduce((sum, row) => sum + row.length * 44 + 8, 0) + 12;
    const height = totalStart + Math.max(total.length, totalLabel.length) * 44 + 18;
    if (width !== 1024 || symbol.height !== width || height > 8192) throw new Error("Invalid card size");
    const canvas = new globalThis.OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(symbol, 0, 0);
    context.textBaseline = "top";
    context.fillStyle = "#192e42";
    context.font = titleFont;
    context.textAlign = "center";
    title.forEach((line, index) => context.fillText(line, width / 2, titleStart + index * 56));
    let y = rowStart;
    context.font = bodyFont;
    for (const [index, lines] of rows.entries()) {
      context.textAlign = "left";
      context.fillText(index + 1 + ".", inset, y);
      lines.forEach((line, i) => context.fillText(line, inset + numberWidth, y + i * 44));
      context.textAlign = "right";
      context.fillText(amounts[index], width - inset, y);
      y += lines.length * 44 + 8;
    }
    context.textAlign = "left";
    totalLabel.forEach((line, i) => context.fillText(line, inset, totalStart + i * 44));
    context.textAlign = "right";
    total.forEach((line, i) => context.fillText(line, width - inset, totalStart + i * 44));
    const png = await canvas.convertToBlob({ type: "image/png" });
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    symbol.close();
  }
}

ipcRenderer.once("render-recipe-card", async (event, { qr, card }) => {
  const port = event.ports[0];
  try {
    const png = await paint(qr, card);
    // Electron's native endpoint receives a structured clone. A transferred DOM ArrayBuffer arrives as null.
    port.postMessage(png);
  } catch {
    port.postMessage(null);
  } finally {
    port.close();
  }
});
