import { describe, expect, it } from "vitest";
import { createImageEntry, extractFigureCaptions, renderImageEntry } from "./imageSupport";

describe("imageSupport", () => {
  describe("createImageEntry", () => {
    it("numbers after the highest existing figure caption", () => {
      const markdown = "![first](first.png)\n\n*Figure 1: First*\n\n*Figure 3: Third*";
      const entry = createImageEntry("/assets/example.png", "System architecture", markdown);

      expect(entry.figureNumber).toBe(4);
      expect(entry.caption).toBe("Figure 4: System architecture");
    });

    it("does not count figure captions inside fenced code", () => {
      const markdown = "```md\n*Figure 99: Example*\n```\n\n*Figure 2: Real figure*";
      expect(createImageEntry("image.png", "Description", markdown).figureNumber).toBe(3);
    });

    it("numbers after Markdig figure captions too", () => {
      const markdown = "^^^\n![third](third.png)\n^^^ Figure 3: Third figure";
      expect(createImageEntry("image.png", "Description", markdown).figureNumber).toBe(4);
    });

    it("starts independently for empty or separate documents", () => {
      const firstDocument = createImageEntry("/first.png", "First", "");
      const secondDocument = createImageEntry("/second.png", "Second", "*Figure 8: Existing*");

      expect(firstDocument.figureNumber).toBe(1);
      expect(secondDocument.figureNumber).toBe(9);
    });

    it("uses an explicitly supplied caption", () => {
      const entry = createImageEntry("/assets/example.png", "System architecture", "", "Architecture overview");
      expect(entry.caption).toBe("Figure 1: Architecture overview");
    });
  });

  describe("extractFigureCaptions", () => {
    it("extracts Markdig figure captions and ignores fenced examples", () => {
      const markdown = "^^^\n![pic](pic.png)\n^^^ Figure 2: Real *caption*\n\n```md\n^^^ Figure 9: Example\n```";
      expect(extractFigureCaptions(markdown)).toEqual([
        { figureNumber: 2, caption: "Real *caption*" },
      ]);
    });
  });

  describe("renderImageEntry", () => {
    it("renders escaped image markdown with a caption", () => {
      const entry = createImageEntry("/assets/example image.png", "System [architecture]", "", "Network *overview*");
      const rendered = renderImageEntry(entry);

      expect(rendered).toBe("^^^\n![System \\[architecture\\]](</assets/example%20image.png>)\n^^^ Figure 1: Network \\*overview\\*");
      expect(extractFigureCaptions(rendered)[0].caption).toBe("Network *overview*");
    });
  });
});
