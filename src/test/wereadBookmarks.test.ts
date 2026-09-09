import * as assert from "assert";
import { describe, it } from "mocha";
import { buildAddBookmarkBody, assertBookmarkAddOk, buildRemoveBookmarkBody, assertBookmarkRemoveOk } from "../api/weread/api/book";
import {
  applyIncomingUnderlines,
  assertAddUnderlinePayload,
  findOwnMarkOverlappingRange,
  mergeUnderlineRanges,
  ownBookmarkMarksForChapter,
  ownBookmarkRangesForChapter,
  ownThoughtRangesForChapter,
  rangesOverlap,
  retainOwnMarks,
  reviewRangesForClickedUnderline,
  stripOwnMark,
} from "../core/wereadBookmarks";

describe("weread bookmarks", () => {
  it("builds official web/book/addBookmark body for mark yellow", () => {
    const body = buildAddBookmarkBody({
      bookId: "b1",
      chapterUid: 9,
      chapterIdx: 2,
      bookVersion: 3,
      range: "3-8",
      markText: "hello",
    });
    assert.equal(body.bookId, "b1");
    assert.equal(body.chapterUid, 9);
    assert.equal(body.chapterIdx, 2);
    assert.equal(body.bookVersion, 3);
    assert.equal(body.range, "3-8");
    assert.equal(body.type, 1);
    assert.equal(body.style, 1);
    assert.equal(body.colorStyle, 5);
    assert.equal(body.markText, Buffer.from("hello", "utf8").toString("base64"));
    const noOptional = buildAddBookmarkBody({
      bookId: "b1",
      chapterUid: 9,
      range: "3-8",
      markText: "hello",
    });
    assert.equal(noOptional.chapterIdx, undefined);
    assert.equal(noOptional.bookVersion, undefined);
  });

  it("rejects addBookmark when official succ is not 1", () => {
    assert.throws(
      () => assertBookmarkAddOk({ succ: 0, bookmarkId: "bm1" }),
      /划线失败，请重试/,
    );
    assert.throws(() => assertBookmarkAddOk({ succ: 1 }), /划线失败，请重试/);
    assert.equal(
      assertBookmarkAddOk({ succ: 1, bookmarkId: "bm1" }).bookmarkId,
      "bm1",
    );
    assert.equal(
      assertBookmarkAddOk({ succ: 1, bookmarkId: 99 }).bookmarkId,
      "99",
    );
  });

  it("builds official web/book/removeBookmark body", () => {
    assert.deepEqual(buildRemoveBookmarkBody("bm1"), { bookmarkId: "bm1" });
    assert.throws(() => assertBookmarkRemoveOk({ succ: 0 }), /取消划线失败/);
    assert.equal(assertBookmarkRemoveOk({ succ: 1 }).succ, 1);
    assert.equal(assertBookmarkRemoveOk({ bookmarkId: "bm1" }).succ, undefined);
  });

  it("rejects invalid underline payloads", () => {
    assert.throws(() => assertAddUnderlinePayload({}), /划线参数无效/);
    const add = assertAddUnderlinePayload({
      bookId: "b1",
      chapterUid: 9,
      range: "3-8",
      markText: "  hello  ",
    });
    assert.equal(add.markText, "hello");
    assert.equal(add.chapterIdx, undefined);
  });

  it("picks this chapter's underline ranges from bookmarklist", () => {
    const ranges = ownBookmarkRangesForChapter(
      {
        updated: [
          { chapterUid: 9, range: "3-8", type: 1 },
          { chapterUid: 9, range: "1-2", type: 0 },
          { chapterUid: 8, range: "10-20", type: 1 },
          { chapterUid: 9, range: "bad", type: 1 },
        ],
      },
      9,
    );
    assert.deepEqual(ranges, ["3-8"]);
  });

  it("keeps bookmarkId for this chapter's underlines", () => {
    const marks = ownBookmarkMarksForChapter(
      {
        updated: [
          { chapterUid: 9, range: "3-8", type: 1, bookmarkId: "bm1" },
          { chapterUid: 9, range: "1-2", type: 0, bookmarkId: "bm0" },
        ],
      },
      9,
    );
    assert.deepEqual(marks, [{ range: "3-8", bookmarkId: "bm1" }]);
    const numeric = ownBookmarkMarksForChapter(
      {
        updated: [
          { chapterUid: 9, range: "3-8", type: 1, bookmarkId: 42 },
        ],
      },
      9,
    );
    assert.deepEqual(numeric, [{ range: "3-8", bookmarkId: "42" }]);
  });

  it("matches chapterUid when one side is a string", () => {
    const ranges = ownBookmarkRangesForChapter(
      { updated: [{ chapterUid: 9, range: "3-8", type: 1 }] },
      "9",
    );
    assert.deepEqual(ranges, ["3-8"]);
  });

  it("picks this chapter's ranges from my thoughts", () => {
    const ranges = ownThoughtRangesForChapter(
      {
        reviews: [
          { review: { chapterUid: 9, range: "3-8" } },
          { review: { chapterUid: 8, range: "10-20" } },
          // 书评没有章节 range
          { review: { chapterUid: 9, range: "" } },
        ],
        updated: [{ chapterUid: 9, range: "30-40" }],
      },
      9,
    );
    assert.deepEqual(ranges, ["30-40", "3-8"]);
  });

  it("treats overlapping official ranges as a hit", () => {
    assert.equal(rangesOverlap("3-8", "3-8"), true);
    assert.equal(rangesOverlap("3-8", "6-12"), true);
    assert.equal(rangesOverlap("10-20", "3-8"), false);
    assert.equal(rangesOverlap("bad", "3-8"), false);
  });

  it("merges own ranges onto hot underlines without duplicating", () => {
    const merged = mergeUnderlineRanges(
      [{ range: "1-5", count: 12, type: 1 }],
      ["1-5", "10-20"],
    );
    assert.deepEqual(merged, [
      { range: "1-5", count: 12, type: 1 },
      { range: "10-20", count: 1, type: 1 },
    ]);
  });

  it("stamps ownMark onto an existing hot or thought range", () => {
    const merged = mergeUnderlineRanges(
      [{ range: "1-5", count: 12, type: 1 }],
      ["1-5", "20-24"],
      [
        { range: "1-5", bookmarkId: "bm1" },
        { range: "10-20", bookmarkId: "bm2" },
      ],
    );
    assert.deepEqual(merged, [
      { range: "1-5", count: 12, type: 1, ownMark: true, bookmarkId: "bm1" },
      { range: "20-24", count: 1, type: 1 },
      { range: "10-20", count: 1, type: 1, ownMark: true, bookmarkId: "bm2", fromBookmark: true },
    ]);
  });

  it("keeps previous ownMark when a refresh omits that range", () => {
    const kept = retainOwnMarks(
      [{ range: "1-5", count: 12, type: 1 }],
      [{ range: "10-20", count: 1, type: 1, ownMark: true }],
    );
    assert.deepEqual(kept, [
      { range: "1-5", count: 12, type: 1 },
      { range: "10-20", count: 1, type: 1, ownMark: true, fromBookmark: true },
    ]);
  });

  it("asks readReviews for the clicked range and overlapping hot ranges", () => {
    const ranges = reviewRangesForClickedUnderline("5-8", [
      { range: "3-10", count: 12, type: 1 },
      { range: "5-8", count: 1, type: 1 },
      { range: "20-30", count: 4, type: 1 },
    ]);
    assert.deepEqual(ranges, ["5-8", "3-10"]);
  });

  it("finds the own mark overlapping a selection range", () => {
    const hit = findOwnMarkOverlappingRange(
      [
        { range: "3-10", count: 12, type: 1 },
        { range: "5-8", count: 1, type: 1, ownMark: true, bookmarkId: "bm1" },
      ],
      "5-8",
    );
    assert.equal(hit?.bookmarkId, "bm1");
    assert.equal(findOwnMarkOverlappingRange([], "5-8"), undefined);
  });

  it("strips ownMark by bookmarkId and drops mark-only rows", () => {
    const next = stripOwnMark(
      [
        { range: "1-5", count: 12, type: 1, ownMark: true, bookmarkId: "bm1" },
        { range: "10-20", count: 1, type: 1, ownMark: true, bookmarkId: "bm2", fromBookmark: true },
      ],
      "bm2",
    );
    assert.deepEqual(next, [
      { range: "1-5", count: 12, type: 1, ownMark: true, bookmarkId: "bm1" },
    ]);
    const keepHot = stripOwnMark(
      [{ range: "1-5", count: 12, type: 1, ownMark: true, bookmarkId: "bm1" }],
      "bm1",
    );
    assert.deepEqual(keepHot, [{ range: "1-5", count: 12, type: 1 }]);
  });

  it("does not restore a removed mark when refresh still includes it", () => {
    const incoming = [
      { range: "10-20", count: 1, type: 1, ownMark: true, bookmarkId: "bm2", fromBookmark: true },
    ];
    const next = applyIncomingUnderlines(incoming, [], new Set(["bm2"]));
    assert.deepEqual(next, []);
  });
});
