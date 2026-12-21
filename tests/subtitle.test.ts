import { describe, expect, it } from "vitest";
import {
  convertSrtToVtt,
  isPdfFile,
  isSubtitleFile,
  isTextPreviewFile,
} from "@/lib/terabox/subtitle";

describe("Subtitle and preview helpers", () => {
  it("converts SRT timestamps and removes numeric cue indexes", () => {
    const srt = [
      "1",
      "00:00:01,500 --> 00:00:04,250",
      "Hello world!",
      "",
      "2",
      "00:00:05,000 --> 00:00:08,100",
      "Second subtitle line.",
    ].join("\r\n");

    const vtt = convertSrtToVtt(srt);
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vtt).toContain("00:00:01.500 --> 00:00:04.250");
    expect(vtt).toContain("00:00:05.000 --> 00:00:08.100");
    expect(vtt).not.toMatch(/^1\n/m);
  });

  it("preserves already valid WebVTT content", () => {
    const vttInput = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nLine";
    expect(convertSrtToVtt(vttInput)).toBe(`${vttInput}\n`);
  });

  it("detects subtitle, pdf, and text preview files", () => {
    expect(isSubtitleFile("movie.srt")).toBe(true);
    expect(isSubtitleFile("movie.vtt")).toBe(true);
    expect(isSubtitleFile("movie.mp4")).toBe(false);
    expect(isPdfFile("manual.PDF")).toBe(true);
    expect(isTextPreviewFile("notes.md")).toBe(true);
    expect(isTextPreviewFile("archive.zip")).toBe(false);
  });
});
