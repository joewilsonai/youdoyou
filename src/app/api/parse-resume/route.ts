import { NextResponse } from "next/server";

export const maxDuration = 30;

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file

async function extractTextFromFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${file.name} exceeds the 10 MB size limit.`);
  }

  const nameLower = file.name.toLowerCase();
  const arrayBuf = await file.arrayBuffer();
  const uint8 = new Uint8Array(arrayBuf);

  if (nameLower.endsWith(".pdf") || file.type === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(uint8);
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text || "").trim();
  }

  if (
    nameLower.endsWith(".docx") ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({
      buffer: Buffer.from(arrayBuf),
    });
    return String(result.value || "").trim();
  }

  if (
    nameLower.endsWith(".txt") ||
    nameLower.endsWith(".md") ||
    nameLower.endsWith(".markdown") ||
    nameLower.endsWith(".json") ||
    file.type.startsWith("text/")
  ) {
    return new TextDecoder("utf-8").decode(uint8).trim();
  }

  throw new Error(
    `Unsupported file type for ${file.name}. Upload PDF, DOCX, TXT, or Markdown (.md).`
  );
}

/**
 * Parses 1 or more uploaded resumes strictly in-memory (zero file retention on disk/storage).
 */
export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const files = formData
      .getAll("files")
      .filter((item): item is File => item instanceof File);

    if (files.length === 0) {
      const single = formData.get("file");
      if (single instanceof File) files.push(single);
    }

    if (files.length === 0) {
      return NextResponse.json(
        { error: "Upload at least one PDF, DOCX, TXT, or Markdown resume." },
        { status: 400 }
      );
    }

    const parsed: Array<{ name: string; chars: number; text: string }> = [];
    for (const file of files.slice(0, 5)) {
      const text = await extractTextFromFile(file);
      if (text.length < 20) {
        throw new Error(
          `Could not extract readable text from ${file.name}. If it is a scanned image PDF, paste the text directly instead.`
        );
      }
      parsed.push({ name: file.name, chars: text.length, text });
    }

    const combinedText = parsed
      .map((p) =>
        parsed.length > 1
          ? `=== SOURCE RESUME: ${p.name} ===\n${p.text}`
          : p.text
      )
      .join("\n\n");

    return NextResponse.json({
      files: parsed.map((p) => ({ name: p.name, chars: p.chars })),
      combinedText,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse resume file.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
