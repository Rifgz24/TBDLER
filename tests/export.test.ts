import { describe, expect, it } from "vitest";
import {
  buildAria2Command,
  buildBatchAria2Script,
  buildCurlCommand,
  buildVlcCommand,
} from "@/lib/terabox/export";
import type { TeraBoxFileItem } from "@/lib/terabox/types";

describe("Download manager export helpers", () => {
  it("escapes shell metacharacters in filenames", () => {
    const cmd = buildAria2Command('my "movie" $(rm -rf).mp4', "https://d.1024tera.com/a");
    expect(cmd).not.toContain("$(");
    expect(cmd).toContain('aria2c -x 16 -s 16 -k 1M -o "my _movie_ _(rm -rf).mp4"');
  });

  it("builds curl, vlc, and batch aria2 scripts while skipping folders", () => {
    expect(buildCurlCommand("file.zip", "https://d.1024tera.com/f")).toContain(
      'curl -L -C - -o "file.zip"'
    );
    expect(buildVlcCommand("https://example.com/api/stream?token=1")).toBe(
      'vlc "https://example.com/api/stream?token=1"'
    );

    const items: TeraBoxFileItem[] = [
      {
        fsId: "1",
        name: "FolderA",
        path: "/FolderA",
        size: 0,
        isDir: true,
        category: "folder",
        thumbnail: null,
        dlink: null,
        proxyUrl: null,
        streamUrl: null,
        streamQualities: [],
        md5: null,
      },
      {
        fsId: "2",
        name: "clip.mp4",
        path: "/clip.mp4",
        size: 1024,
        isDir: false,
        category: "video",
        thumbnail: null,
        dlink: "https://d.1024tera.com/clip",
        proxyUrl: "/api/proxy?token=abc",
        streamUrl: null,
        streamQualities: [],
        md5: null,
      },
    ];

    const script = buildBatchAria2Script(items, "https://tbdler.vercel.app");
    expect(script.split("\n")).toHaveLength(1);
    expect(script).toContain("clip.mp4");
    expect(script).toContain("https://tbdler.vercel.app/api/proxy?token=abc&redirect=1");
  });
});
