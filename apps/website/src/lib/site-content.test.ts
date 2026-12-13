import { TEMPLATES } from "@clots/client-runtime/templates";
import { describe, expect, it } from "bun:test";

import { COMPARISONS } from "@/lib/comparisons";
import { DOC_ENTRIES, loadDoc } from "@/lib/docs";
import { FEATURES } from "@/lib/features";
import {
  headingSlug,
  parseMarkdown,
  rewriteDocHref,
  type InlineNode,
  type MarkdownBlock,
} from "@/lib/markdown";

/** Collects every link target recursively from parsed Markdown blocks. */
function collectLinks(blocks: MarkdownBlock[]): string[] {
  const hrefs: string[] = [];

  const visitInline = (nodes: InlineNode[]) => {
    for (const node of nodes) {
      if (node.type === "link") {
        hrefs.push(node.href);
        visitInline(node.children);
      } else if (node.type === "strong" || node.type === "em") {
        visitInline(node.children);
      }
    }
  };

  for (const block of blocks) {
    if (block.type === "heading" || block.type === "paragraph") {
      visitInline(block.children);
    } else if (block.type === "callout" || block.type === "blockquote") {
      hrefs.push(...collectLinks(block.blocks));
    } else if (block.type === "list") {
      for (const item of block.items) {
        hrefs.push(...collectLinks(item));
      }
    } else if (block.type === "table") {
      for (const cell of block.headers) {
        visitInline(cell);
      }

      for (const row of block.rows) {
        for (const cell of row) {
          visitInline(cell);
        }
      }
    }
  }

  return hrefs;
}

/** Collects every picture block recursively from parsed Markdown blocks. */
function collectPictures(blocks: MarkdownBlock[]): Extract<MarkdownBlock, { type: "picture" }>[] {
  const pictures: Extract<MarkdownBlock, { type: "picture" }>[] = [];

  for (const block of blocks) {
    if (block.type === "picture") {
      pictures.push(block);
    } else if (block.type === "callout" || block.type === "blockquote") {
      pictures.push(...collectPictures(block.blocks));
    } else if (block.type === "list") {
      for (const item of block.items) {
        pictures.push(...collectPictures(item));
      }
    }
  }

  return pictures;
}

describe("website markdown and content registries", () => {
  it("rewrites relative markdown links to /docs routes", () => {
    expect(rewriteDocHref("./install.md#build-from-source")).toBe(
      "/docs/install#build-from-source",
    );
    expect(rewriteDocHref("./desktop.md")).toBe("/docs/desktop");
    expect(rewriteDocHref("https://tailscale.com")).toBe("https://tailscale.com");
  });

  it("generates GitHub-style heading anchors", () => {
    expect(headingSlug("Turn it on in the app")).toBe("turn-it-on-in-the-app");
    expect(headingSlug("The bot's browser")).toBe("the-bots-browser");
    expect(headingSlug("2. Install the `clots` CLI")).toBe("2-install-the-clots-cli");
  });

  it("loads every repo doc and resolves all internal /docs links and anchors", () => {
    const headingsBySlug = new Map<string, Set<string>>();

    for (const entry of DOC_ENTRIES) {
      const loaded = loadDoc(entry.slug);
      expect(loaded).toBeDefined();
      expect(loaded!.parsed.title.length).toBeGreaterThan(0);
      expect(loaded!.parsed.blocks.length).toBeGreaterThan(0);
      headingsBySlug.set(entry.slug, new Set(loaded!.parsed.headings.map((heading) => heading.id)));
    }

    for (const entry of DOC_ENTRIES) {
      const loaded = loadDoc(entry.slug)!;
      const links = collectLinks(loaded.parsed.blocks);

      for (const href of links) {
        if (!href.startsWith("/docs/")) {
          continue;
        }

        const [pathPart, anchor] = href.slice("/docs/".length).split("#");
        const targetHeadings = headingsBySlug.get(pathPart!);
        expect(targetHeadings).toBeDefined();

        if (anchor) {
          expect(targetHeadings!.has(anchor)).toBe(true);
        }
      }

      const pictures = collectPictures(loaded.parsed.blocks);

      for (const picture of pictures) {
        expect(picture.lightSrc).toMatch(/^\.\/assets\/.+\.png$/);
      }
    }
  });

  it("parses all built-in template instructions and skill bodies", () => {
    expect(TEMPLATES.length).toBeGreaterThan(0);

    for (const template of TEMPLATES) {
      const parsedInstructions = parseMarkdown(template.instructions);
      expect(parsedInstructions.blocks.length).toBeGreaterThan(0);

      for (const skill of template.skills) {
        const parsedSkill = parseMarkdown(skill.body);
        expect(parsedSkill.blocks.length).toBeGreaterThan(0);
      }
    }
  });

  it("keeps feature and comparison slugs unique and cross-linked to valid docs", () => {
    const docSlugs = new Set(DOC_ENTRIES.map((entry) => entry.slug));
    const featureSlugs = new Set(FEATURES.map((feature) => feature.slug));
    const comparisonSlugs = new Set(COMPARISONS.map((comparison) => comparison.slug));

    expect(featureSlugs.size).toBe(FEATURES.length);
    expect(comparisonSlugs.size).toBe(COMPARISONS.length);

    for (const feature of FEATURES) {
      for (const link of feature.docLinks) {
        if (link.href.startsWith("/docs/")) {
          const slug = link.href.slice("/docs/".length).split("#")[0]!;
          expect(docSlugs.has(slug)).toBe(true);
        }
      }
    }
  });
});
