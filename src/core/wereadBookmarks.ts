export type UnderlineLike = {
  range: string;
  count: number;
  type: number;
  /** 官方马克笔（style=1）的我的划线，阅读器用背景色 */
  ownMark?: boolean;
  bookmarkId?: string;
  /** 仅来自 bookmarklist、不是热门/想法那条 range */
  fromBookmark?: boolean;
};

export type OwnBookmarkMark = {
  range: string;
  bookmarkId?: string;
  fromBookmark?: boolean;
};

export function normalizeBookmarkId(value: unknown): string | undefined {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    const id = String(value);
    return id ? id : undefined;
  }
  return undefined;
}

export function isUnderlineRange(range: unknown): range is string {
  if (typeof range !== "string" || !range) return false;
  const parts = range.split("-");
  if (parts.length !== 2) return false;
  const start = Number(parts[0]);
  const end = Number(parts[1]);
  return Number.isInteger(start) && Number.isInteger(end) && end > start;
}

/** 官方 Range.isIntersect：两端都是半开区间 [start, end) */
export function rangesOverlap(left: unknown, right: unknown): boolean {
  if (!isUnderlineRange(left) || !isUnderlineRange(right)) return false;
  const [ls, le] = left.split("-").map(Number);
  const [rs, re] = right.split("-").map(Number);
  return ls < re && rs < le;
}

export function sameChapterUid(left: unknown, right: unknown): boolean {
  if (left == null || right == null) return false;
  const a = Number(left);
  const b = Number(right);
  return Number.isFinite(a) && a === b;
}

export function ownBookmarkRangesForChapter(
  bookmarkList: unknown,
  chapterUid: number | string,
): string[] {
  if (!bookmarkList || typeof bookmarkList !== "object") return [];
  const updated = (bookmarkList as { updated?: unknown }).updated;
  if (!Array.isArray(updated)) return [];
  const ranges: string[] = [];
  for (const item of updated) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      chapterUid?: unknown;
      range?: unknown;
      type?: unknown;
    };
    if (!sameChapterUid(row.chapterUid, chapterUid)) continue;
    // type=0 是书签，type=1 才是划线
    if (row.type != null && Number(row.type) !== 1) continue;
    if (!isUnderlineRange(row.range)) continue;
    ranges.push(row.range);
  }
  return ranges;
}

export function ownBookmarkMarksForChapter(
  bookmarkList: unknown,
  chapterUid: number | string,
): OwnBookmarkMark[] {
  if (!bookmarkList || typeof bookmarkList !== "object") return [];
  const updated = (bookmarkList as { updated?: unknown }).updated;
  if (!Array.isArray(updated)) return [];
  const marks: OwnBookmarkMark[] = [];
  for (const item of updated) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      chapterUid?: unknown;
      range?: unknown;
      type?: unknown;
      bookmarkId?: unknown;
    };
    if (!sameChapterUid(row.chapterUid, chapterUid)) continue;
    if (row.type != null && Number(row.type) !== 1) continue;
    if (!isUnderlineRange(row.range)) continue;
    const bookmarkId = normalizeBookmarkId(row.bookmarkId);
    marks.push({ range: row.range, bookmarkId });
  }
  return marks;
}

/**
 * 从「我的想法」列表里取本章的 range。
 * 官方划选写想法只调 /web/review/add，不会另建 bookmark，
 * 划线是想法自带的 range 渲染出来的。
 */
export function ownThoughtRangesForChapter(
  reviewList: unknown,
  chapterUid: number | string,
): string[] {
  if (!reviewList || typeof reviewList !== "object") return [];
  const source = reviewList as { updated?: unknown; reviews?: unknown };
  const rows = [
    ...(Array.isArray(source.updated) ? source.updated : []),
    ...(Array.isArray(source.reviews) ? source.reviews : []),
  ];
  const ranges: string[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    // /web/review/list 的 reviews 项是 { review: {...} }，updated 项则是扁平的
    const wrapped = (item as { review?: unknown }).review;
    const row = (wrapped && typeof wrapped === "object" ? wrapped : item) as {
      chapterUid?: unknown;
      range?: unknown;
    };
    if (!sameChapterUid(row.chapterUid, chapterUid)) continue;
    if (!isUnderlineRange(row.range)) continue;
    ranges.push(row.range);
  }
  return ranges;
}

function asMark(entry: string | OwnBookmarkMark): OwnBookmarkMark | null {
  if (typeof entry === "string") {
    return isUnderlineRange(entry) ? { range: entry } : null;
  }
  if (!entry || !isUnderlineRange(entry.range)) return null;
  return entry;
}

export function mergeUnderlineRanges(
  hot: UnderlineLike[],
  ownRanges: string[],
  markRanges: Array<string | OwnBookmarkMark> = [],
): UnderlineLike[] {
  const items: UnderlineLike[] = hot.map(item => ({ ...item }));
  const indexByRange = new Map<string, number>();
  items.forEach((item, index) => {
    if (isUnderlineRange(item.range)) indexByRange.set(item.range, index);
  });

  const upsert = (range: string, patch: Partial<UnderlineLike>) => {
    const existing = indexByRange.get(range);
    if (existing != null) {
      items[existing] = { ...items[existing], ...patch };
      return;
    }
    indexByRange.set(range, items.length);
    items.push({ range, count: 1, type: 1, ...patch });
  };

  for (const range of ownRanges) {
    if (!isUnderlineRange(range) || indexByRange.has(range)) continue;
    upsert(range, {});
  }
  for (const entry of markRanges) {
    const mark = asMark(entry);
    if (!mark) continue;
    const existing = indexByRange.get(mark.range);
    if (existing != null) {
      upsert(mark.range, {
        ownMark: true,
        ...(mark.bookmarkId ? { bookmarkId: mark.bookmarkId } : {}),
      });
      continue;
    }
    upsert(mark.range, {
      ownMark: true,
      fromBookmark: true,
      ...(mark.bookmarkId ? { bookmarkId: mark.bookmarkId } : {}),
    });
  }
  return items;
}

/** 刷新本章划线时，bookmarklist 失败也不要丢掉刚划上的马克笔 */
export function retainOwnMarks(
  incoming: UnderlineLike[],
  previous: UnderlineLike[],
): UnderlineLike[] {
  const marks = previous
    .filter(item => item.ownMark)
    .map(item => ({
      range: item.range,
      bookmarkId: item.bookmarkId,
      fromBookmark: item.fromBookmark,
    }));
  return mergeUnderlineRanges(incoming, [], marks);
}

/** 取消划线后刷新 bookmarklist 可能仍带回旧 mark，不能再 retain */
export function applyIncomingUnderlines(
  incoming: UnderlineLike[],
  previous: UnderlineLike[],
  removedBookmarkIds: ReadonlySet<string>,
): UnderlineLike[] {
  let next = retainOwnMarks(incoming, previous);
  for (const id of removedBookmarkIds) {
    next = stripOwnMark(next, id);
  }
  return next;
}

export function findOwnMarkOverlappingRange(
  underlines: UnderlineLike[],
  range: string,
): UnderlineLike | undefined {
  return underlines.find(
    item => item.ownMark && item.bookmarkId && rangesOverlap(item.range, range),
  );
}

export function stripOwnMark(
  underlines: UnderlineLike[],
  bookmarkId: string,
): UnderlineLike[] {
  const next: UnderlineLike[] = [];
  for (const item of underlines) {
    if (item.bookmarkId !== bookmarkId) {
      next.push(item);
      continue;
    }
    if (item.fromBookmark) continue;
    next.push({
      range: item.range,
      count: item.count,
      type: item.type,
    });
  }
  return next;
}

export type RemoveUnderlinePayload = {
  bookmarkId: string;
};

export function assertRemoveUnderlinePayload(payload: unknown): {
  bookmarkId: string;
} {
  if (!payload || typeof payload !== "object") {
    throw new Error("取消划线参数无效");
  }
  const bookmarkId = (payload as { bookmarkId?: unknown }).bookmarkId;
  if (typeof bookmarkId !== "string" || !bookmarkId) {
    throw new Error("取消划线参数无效");
  }
  return { bookmarkId };
}

export type AddUnderlinePayload = {
  bookId: string;
  chapterUid: number;
  chapterIdx?: number;
  bookVersion?: number;
  range: string;
  markText: string;
};

export function assertAddUnderlinePayload(payload: unknown): AddUnderlinePayload {
  if (!payload || typeof payload !== "object") {
    throw new Error("划线参数无效");
  }
  const row = payload as Record<string, unknown>;
  const { bookId, chapterUid, range, markText, chapterIdx, bookVersion } = row;
  if (
    typeof bookId !== "string" ||
    !bookId ||
    typeof chapterUid !== "number" ||
    !Number.isFinite(chapterUid) ||
    !isUnderlineRange(range) ||
    typeof markText !== "string"
  ) {
    throw new Error("划线参数无效");
  }
  const trimmed = markText.trim();
  if (!trimmed) {
    throw new Error("划线参数无效");
  }
  const result: AddUnderlinePayload = {
    bookId,
    chapterUid,
    range,
    markText: trimmed,
  };
  if (chapterIdx !== undefined) {
    if (typeof chapterIdx !== "number" || !Number.isFinite(chapterIdx)) {
      throw new Error("划线参数无效");
    }
    result.chapterIdx = chapterIdx;
  }
  if (bookVersion !== undefined) {
    if (typeof bookVersion !== "number" || !Number.isFinite(bookVersion)) {
      throw new Error("划线参数无效");
    }
    result.bookVersion = bookVersion;
  }
  return result;
}

/** 点划线拉想法：自己的 range 可能和热门 range 不完全相同，要一起问 readReviews */
export function reviewRangesForClickedUnderline(
  clicked: string,
  underlines: UnderlineLike[],
): string[] {
  const seen = new Set<string>();
  const ranges: string[] = [];
  const add = (range: string) => {
    if (!isUnderlineRange(range) || seen.has(range)) return;
    seen.add(range);
    ranges.push(range);
  };
  add(clicked);
  for (const item of underlines) {
    if (rangesOverlap(item.range, clicked)) add(item.range);
  }
  return ranges;
}
