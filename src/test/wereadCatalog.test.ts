import * as assert from "assert";
import { describe, it } from "mocha";
import {
  flattenCatalogToc,
  parseCatalogChapters,
} from "../core/wereadCatalog";

describe("weread catalog toc", () => {
  it("keeps loadable chapters separate from in-chapter sections", () => {
    const chapters = parseCatalogChapters({
      data: [
        {
          updated: [
            {
              chapterUid: 2,
              chapterIdx: 2,
              title: "Chapter 02",
              level: 1,
              anchors: [
                { title: "Section 1 不要批评", level: 2, anchor: "sec-1" },
                { title: "Section 2 真诚的赞赏", level: 2 },
              ],
            },
            { chapterUid: 3, title: "Chapter 03", level: 1 },
          ],
        },
      ],
    });
    assert.equal(chapters.length, 2);
    assert.equal(chapters[0].chapterUid, 2);
    const toc = flattenCatalogToc(chapters);
    assert.deepEqual(
      toc.map(row => ({
        kind: row.kind,
        title: row.title,
        level: row.level,
        chapterIndex: row.chapterIndex,
        anchor: row.anchor,
      })),
      [
        {
          kind: "chapter",
          title: "Chapter 02",
          level: 1,
          chapterIndex: 0,
          anchor: undefined,
        },
        {
          kind: "anchor",
          title: "Section 1 不要批评",
          level: 2,
          chapterIndex: 0,
          anchor: "sec-1",
        },
        {
          kind: "anchor",
          title: "Section 2 真诚的赞赏",
          level: 2,
          chapterIndex: 0,
          anchor: undefined,
        },
        {
          kind: "chapter",
          title: "Chapter 03",
          level: 1,
          chapterIndex: 1,
          anchor: undefined,
        },
      ],
    );
  });

  it("prefers updated then chapters, and skips untitled anchors", () => {
    const fromChapters = parseCatalogChapters({
      data: [{ chapters: [{ chapterUid: 1, title: "前言", level: 1 }] }],
    });
    assert.equal(fromChapters[0].title, "前言");
    const toc = flattenCatalogToc([
      {
        chapterUid: 1,
        title: "章",
        level: 1,
        anchors: [{ title: "", level: 2 }, { title: "有标题", level: 3 }],
      },
    ]);
    assert.equal(toc.length, 2);
    assert.equal(toc[1].title, "有标题");
    assert.equal(toc[1].level, 3);
  });
});

describe("weread catalog duplicate entries", () => {
  it("shows chapter headings and identical sections once, keeping distinct navigation targets", () => {
    const chapters = parseCatalogChapters({
      data: [{
        updated: [
          {
            chapterUid: 7,
            title: "第7章 健身有捷径吗？详解补剂",
            level: 1,
            anchors: [
              { title: "第7章 健身有捷径吗？详解补剂", level: 1, anchor: "chapter-7" },
              { title: "7.1 健身补剂到底有用没用", level: 2 },
              { title: "7.2 可笑的蛋白粉无用论", level: 2, anchor: "section-7-2" },
              { title: "7.2 可笑的蛋白粉无用论", level: 2, anchor: "section-7-2" },
              { title: "小结", level: 2, anchor: "summary-first" },
              { title: "小结", level: 2, anchor: "summary-second" },
            ],
          },
          {
            chapterUid: 8,
            title: " 第8章 ",
            anchors: [
              { title: "第8章", level: 1 },
              { title: "小结", level: 2, anchor: "summary-first" },
            ],
          },
        ],
      }],
    });

    assert.deepStrictEqual(
      flattenCatalogToc(chapters).map(row => [
        row.kind, row.chapterIndex, row.chapterUid, row.title, row.anchor,
      ]),
      [
        ["chapter", 0, 7, "第7章 健身有捷径吗？详解补剂", "chapter-7"],
        ["anchor", 0, 7, "7.1 健身补剂到底有用没用", undefined],
        ["anchor", 0, 7, "7.2 可笑的蛋白粉无用论", "section-7-2"],
        ["anchor", 0, 7, "小结", "summary-first"],
        ["anchor", 0, 7, "小结", "summary-second"],
        ["chapter", 1, 8, "第8章", null],
        ["anchor", 1, 8, "小结", "summary-first"],
      ],
    );
  });
});
