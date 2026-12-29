import { xAJAX, xItem, xUser } from "../../types/x";

function collectPresentedTcoUrls(legacy: any): Set<string> {
  const urls = new Set<string>();
  for (const media of legacy?.extended_entities?.media || []) {
    if (media?.url) urls.add(media.url);
  }
  return urls;
}

function stripPresentedTcoLinks(text: string, presented: Set<string>) {
  return text
    .replace(/\s*https:\/\/t\.co\/\S+/g, (match) => {
      const url = match.trim();
      return presented.has(url) ? "" : match;
    })
    .trim();
}

export function extractCt0FromCookie(cookie: string): string | undefined {
  const match = cookie.match(/(?:^|;\s*)ct0=([^;]+)/);
  return match?.[1]?.trim() || undefined;
}

export function extractTwidFromCookie(cookie: string): string | undefined {
  const match = cookie.match(/(?:^|;\s*)twid=u%3D(\d+)/);
  return match?.[1];
}

export function mapXTweetToXItem(tweet: any): xItem | null {
  if (!tweet) return null;

  // 兼容不同的 Tweet 包装结构
  let t = tweet;
  if (t?.__typename === "TweetWithVisibilityResults" && t.tweet) {
    t = t.tweet;
  }
  if (t?.tweet_results?.result) {
    t = t.tweet_results.result;
  }
  if (t?.result) {
    t = t.result;
  }

  if (!t?.legacy) {
    return null;
  }
  const legacy = t.legacy;

  const truncateText = (value: string, maxLength: number) => {
    const normalized = value.replace(/\r\n/g, "\n").trim();
    if (normalized.length <= maxLength) {
      return normalized;
    }
    return normalized.slice(0, maxLength).trimEnd() + "...";
  };

  let userResult =
    t.core?.user_results?.result || t.author?.user_results?.result;
  if (userResult?.result) {
    userResult = userResult.result;
  }
  const userLegacy = userResult?.legacy;
  const userCore = userResult?.core;

  let user: xUser | undefined;
  if (userResult) {
    const name = userLegacy?.name || userCore?.name || userResult.name;
    const sName =
      userLegacy?.screen_name ||
      userCore?.screen_name ||
      userResult.screen_name;
    const avatarUrl =
      userResult.avatar?.image_url ||
      userLegacy?.profile_image_url_https ||
      userResult.profile_image_url_https;

    user = {
      id: userResult.rest_id || "0",
      name,
      screen_name_raw: sName,
      screen_name:
        name && sName && name !== sName
          ? `${name} (@${sName})`
          : name || sName || "Unknown",
      avatar_hd: avatarUrl?.replace("_normal", ""),
      avatar_large: avatarUrl?.replace("_normal", ""),
      followers_count: userLegacy?.followers_count || 0,
      following:
        userLegacy?.following ||
        userResult.relationship_perspectives?.following ||
        false,
    };
  } else {
    user = {
      id: legacy.user_id_str || "0",
      screen_name: "User_" + legacy.user_id_str,
    };
  }

  const pic_ids: string[] = [];
  const pic_infos: any = {};

  if (legacy.extended_entities?.media) {
    legacy.extended_entities.media.forEach((m: any) => {
      const picId = m.id_str;
      pic_ids.push(picId);
      pic_infos[picId] = {
        pic_id: picId,
        // GIF 动图也当作视频处理，因为有 video_info.variants
        type: m.type === "video" || m.type === "animated_gif" ? "video" : "pic",
        large: {
          url: m.media_url_https,
          width: m.original_info?.width || 0,
          height: m.original_info?.height || 0,
        },
        bmiddle: {
          url: m.media_url_https,
          width: m.original_info?.width || 0,
          height: m.original_info?.height || 0,
        },
        thumbnail: {
          url: m.media_url_https,
          width: m.original_info?.width || 0,
          height: m.original_info?.height || 0,
        },
        largest: {
          url: m.media_url_https,
          width: m.original_info?.width || 0,
          height: m.original_info?.height || 0,
        },
      };

      if (m.type === "video" || m.type === "animated_gif") {
        pic_infos[picId].video_url = m.video_info?.variants?.find(
          (v: any) => v.content_type === "video/mp4",
        )?.url;
      }
    });
  }

  // 处理长推文 (NoteTweet)。只去掉已经单独展示的媒体短链，普通外链保留。
  const summaryText = stripPresentedTcoLinks(
    legacy.full_text || "",
    collectPresentedTcoUrls(legacy),
  );
  const noteTweetText = t.note_tweet?.note_tweet_results?.result?.text;
  const longTextContent = noteTweetText || summaryText;
  const isLongText =
    !!t.note_tweet?.is_expandable ||
    (!!noteTweetText && noteTweetText !== summaryText);
  const previewText = isLongText
    ? truncateText(longTextContent, 140)
    : summaryText;

  const retweetedTweetRaw =
    t.retweeted_status_result?.result || legacy.retweeted_status_result?.result;
  const quotedTweetRaw =
    t.quoted_status_result?.result || legacy.quoted_status_result?.result;

  const is_retweet = !!retweetedTweetRaw;
  const is_quote = !!quotedTweetRaw && !is_retweet;

  const retweetedTweet = retweetedTweetRaw || quotedTweetRaw;
  const retweeted_status = retweetedTweet
    ? mapXTweetToXItem(retweetedTweet)
    : undefined;

  const articleResult = t.article?.article_results?.result;
  let article: xItem["article"];
  if (articleResult) {
    article = {
      id: articleResult.rest_id,
      title: articleResult.title,
      preview_text: articleResult.preview_text,
      cover_url: articleResult.cover_media?.media_info?.original_img_url,
    };
  }

  let autoTranslatedText: string | undefined;
  const grokTranslated = t.grok_translated_post_with_availability;
  if (grokTranslated?.is_available && grokTranslated?.data) {
    autoTranslatedText = grokTranslated.data.translation || undefined;
  }

  return {
    id: legacy.id_str || legacy.conversation_id_str,
    text: previewText,
    text_raw: previewText,
    isLongText,
    longTextContent,
    source: legacy.source || "X",
    pic_ids,
    mblogid: legacy.id_str,
    mblogtype: 0,
    bid: legacy.id_str,
    pic_infos,
    created_at: legacy.created_at,
    user,
    comments_count: legacy.reply_count || 0,
    reposts_count: legacy.retweet_count || 0,
    attitudes_count: legacy.favorite_count || 0,
    attitudes_status: legacy.favorited ? 1 : 0,
    pic_num: pic_ids.length,
    comments: undefined,
    retweeted_status: retweeted_status || undefined,
    article,
    is_retweet,
    is_quote,
    translatedText: autoTranslatedText,
    autoTranslatedText,
  };
}

export function parseXTimelineToXAJAX(data: any): xAJAX {
  const statuses: xItem[] = [];
  let cursor = "";

  const extractInstructions = (obj: any): any[] => {
    if (!obj) return [];
    if (obj.instructions) return obj.instructions;
    for (const key in obj) {
      if (typeof obj[key] === "object") {
        const res = extractInstructions(obj[key]);
        if (res.length > 0) return res;
      }
    }
    return [];
  };

  const instructions = extractInstructions(data);

  const processItem = (itemContent: any) => {
    if (
      itemContent?.itemType === "TimelineTweet" ||
      itemContent?.tweet_results?.result
    ) {
      const tweetContent = itemContent.tweet_results?.result;
      if (tweetContent) {
        const mapped = mapXTweetToXItem(tweetContent);
        if (mapped) statuses.push(mapped);
      }
    }
  };

  const handleEntry = (entry: any) => {
    if (!entry) return;
    const entryId = entry.entryId || "";
    const content = entry.content || {};

    // 先识别模块。conversation-* 也可能是会话模块，不能先走单条分支。
    if (
      content.entryType === "TimelineTimelineModule" ||
      Array.isArray(content.items)
    ) {
      const items = content.items || [];
      for (const mItem of items) {
        processItem(mItem.item?.itemContent);
      }
    } else if (
      entryId.startsWith("tweet-") ||
      entryId.startsWith("conversation-") ||
      content.itemContent?.itemType === "TimelineTweet"
    ) {
      processItem(content.itemContent);
    } else if (
      entryId.startsWith("cursor-bottom") ||
      content.cursorType === "Bottom"
    ) {
      if (content.value) {
        cursor = content.value;
      }
    }
  };

  for (const instruction of instructions) {
    if (instruction.type === "TimelineAddEntries") {
      for (const entry of instruction.entries || []) {
        handleEntry(entry);
      }
    } else if (instruction.type === "TimelineReplaceEntry") {
      handleEntry(instruction.entry);
    }
  }

  return {
    ok: 1,
    since_id: 0,
    max_id: 0,
    total_number: statuses.length,
    statuses,
    since_id_str: "",
    max_id_str: cursor,
    data,
    payload: data,
  };
}
