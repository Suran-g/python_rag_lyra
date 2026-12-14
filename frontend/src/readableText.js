// Clean a display copy. Downloads and the knowledge base keep the original text.
export function readableText(value) {
  const text = value.replace(/\r\n?/g, "\n")
    .replace(/^---\n(?=[\w-]+:[ \t])[^]*?\n---(?:\n|$)/, "")
    .replace(/<!--[^]*?-->/g, "")
    .replace(/\{\*[^]*?\*\}/g, "")
    .replace(/\{\s*#[\w-]+\s*\}/g, "");

  let fence = "";
  let block = [];
  const lines = [];
  for (const line of text.split("\n")) {
    const marker = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        const contents = block.join("\n").trim();
        // Preserve standalone examples that are plain URLs.
        if (/^https?:\/\/\S+$/.test(contents)) lines.push(contents);
        fence = "";
        block = [];
      } else {
        block.push(line);
      }
      continue;
    }
    if (marker) {
      fence = marker[1];
      continue;
    }
    lines.push(line);
  }
  return lines.join("\n")
    .replace(/^[ \t]{0,3}(?:-{3,}|\*{3,}|_{3,}|={3,})[ \t]*$/gm, "")
    .replace(/^[ \t]{0,3}((?:\[\d+\][ \t]+)?)#{1,6}[ \t]+/gm, "$1")
    .replace(/^[ \t]{0,3}(?:>[ \t]*)+/gm, "")
    .replace(/^[ \t]*!!![ \t]+\w+(?:[ \t]+"([^"]+)")?[ \t]*$/gm, "$1")
    .replace(/^[ \t]*\/{3,}(?:[ \t]+[\w-]+(?:[ \t]*\|[ \t]*(.*))?)?[ \t]*$/gm, "$1")
    .replace(/^[ \t]*[-*+][ \t]+/gm, "")
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/<\/?(?:dfn|span|details|summary|kbd|sup|sub|em|strong|i|b|code|p)\b[^>]*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/(`+)([^`\n]+)\1/g, "$2")
    .replace(/(\*\*|__|~~)([^\n]+?)\1/g, "$2")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n(?:[ \t]*\n){2,}/g, "\n\n")
    .trim();
}

export function readableExcerpt(value) {
  return readableText(value)
    // Historical windows may end in the middle of a URL or its separator.
    .replace(/(?:^|\n)[ \t]*(?:(?:或|或者)[ \t]*\n+)?[ \t]*(?:h|ht|htt|https?|https?:\/?\/?)[ \t]*$/, "")
    .trimEnd();
}
