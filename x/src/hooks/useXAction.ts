import { useCallback, useState, useMemo, useRef } from "react";
import {
  xCommentParams,
  xItem,
  xRepostParams,
  xUser,
  uploadType,
} from "../../../types/x";
import { updateXList } from "../utils/updateXList";
import { xSendParams } from "../types";
import { useRequest } from "./useRequest";
import { XApi } from "../api";

export function mergeUniqueXItems(currentList: xItem[], incomingList: xItem[]) {
  const seen = new Set<string>();
  const merged: xItem[] = [];

  const getUniqueId = (item: xItem) => {
    return String(item.id || item.mblogid || item.bid || "").trim();
  };

  for (const item of [...currentList, ...incomingList]) {
    const key = getUniqueId(item);
    if (!key || key === "undefined" || key === "null" || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(item);
  }

  return merged;
}

function getSeenTweetIds(items: xItem[], limit = 20) {
  const seenIds: string[] = [];

  for (const item of items) {
    const id = item.id || item.mblogid || item.bid;
    if (!id) {
      continue;
    }
    seenIds.push(String(id));
    if (seenIds.length >= limit) {
      break;
    }
  }

  return seenIds;
}

const useXAction = () => {
  // X列表相关状态
  const [list, setList] = useState<xItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isFetching, setIsFetching] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [userXPage, setUserXPage] = useState(1); // 用户X页码
  const [userXCursor, setUserXCursor] = useState<string>("");
  const [maxId, setMaxId] = useState<number | string>(0);
  const [followingList, setFollowingList] = useState<xUser[]>([]);
  const [followingCursor, setFollowingCursor] = useState<string>("");
  const [isFetchingFollowing, setIsFetchingFollowing] = useState(false);
  const [followingHasLoaded, setFollowingHasLoaded] = useState(false);
  const [followingError, setFollowingError] = useState(false);
  const listRequestSeq = useRef(0);
  const userBlogSeq = useRef(0);
  const followingSeq = useRef(0);
  const likeInflight = useRef(new Set<string>());

  // 当前操作项相关状态
  const [curItem, setCurItem] = useState<xItem>();

  // 用户详情相关状态
  const [userDetailVisible, setUserDetailVisible] = useState(false);
  const [userDetail, setUserDetail] = useState<xUser>();

  // 发送状态相关
  const [sendLoading, setSendLoading] = useState(false);
  const { request, messageApi } = useRequest();

  const apiClient = useMemo(() => new XApi(request), [request]);

  // 更新X列表
  const updateList = useCallback(
    (matcher: (item: xItem) => boolean, updater: (item: xItem) => xItem) => {
      setList((list) => updateXList(list, matcher, updater));
    },
    [],
  );



  // 请求数据（主列表/用户X）
  const getListData = useCallback(
    async (payload: string, replace = false) => {
      if (isFetching && !replace) return;
      const seq = ++listRequestSeq.current;
      setIsFetching(true);
      let newPayload = payload;
      let requestPayload:
        | string
        | { group_id: string; refresh: boolean; seenTweetIds: string[] } =
        payload;
      const currentMaxId = replace ? 0 : maxId;

      if (replace) {
        setMaxId(0);
        setUserXCursor("");
        requestPayload = {
          group_id: payload,
          refresh: true,
          seenTweetIds: getSeenTweetIds(list),
        };
      }

      if (!replace && currentMaxId !== 0 && currentMaxId !== "") {
        // If we have a max_id, use it.
        // Remove since_id if it exists.
        newPayload = newPayload.replace(/&?since_id=\d+/, "");
        // Add or replace max_id.
        if (newPayload.includes("max_id=")) {
          newPayload = newPayload.replace(
            /max_id=[^&]+/,
            `max_id=${currentMaxId}`,
          );
        } else {
          newPayload = `${newPayload}&max_id=${currentMaxId}`;
        }
      }
      try {
        if (!replace) {
          requestPayload = newPayload;
        }
        const result = await apiClient.getListData(requestPayload);
        if (seq !== listRequestSeq.current) return;
        if (result.ok === 0) {
          if (result.msg?.includes("429")) {
            messageApi.error("请求过快，已被 X 平台限流，请稍后再试 (429)");
          } else {
            messageApi.error(result.msg || "请求失败");
          }
          return;
        }
        const nextCursor = result.max_id_str || String(result.max_id || "");
        setMaxId(nextCursor || 0);
        setHasMore(!!nextCursor);
        const newList = (result.statuses || []).filter((item) => item.mblogtype !== 1);
        setList((currentList) =>
          replace ? newList : mergeUniqueXItems(currentList, newList),
        );
        const wtotal = result.total_number ?? 9999;
        setTotal(wtotal);
      } catch (e: any) {
        if (seq !== listRequestSeq.current) return;
        const msg = e?.message || "请求失败";
        if (String(msg).includes("429")) {
          messageApi.error("请求过快，已被 X 平台限流，请稍后再试 (429)");
        } else {
          messageApi.error(msg);
        }
      } finally {
        if (seq === listRequestSeq.current) setIsFetching(false);
      }
    },
    [apiClient, isFetching, list, maxId, messageApi],
  );

  const getUserBlogData = useCallback(
    async (uid: string | number, cursor?: string) => {
      if (isFetching && cursor) return;
      const seq = ++userBlogSeq.current;
      setIsFetching(true);
      try {
        const result = await apiClient.getUserBlogData(uid, cursor);
        if (seq !== userBlogSeq.current) return;
        if (result.ok === 0) {
          messageApi.error(result.msg || "获取用户推文失败");
          return;
        }
        const newList = result.statuses || [];
        setList((currentList) =>
          cursor ? [...currentList, ...newList] : newList,
        );
        setUserXCursor(result.max_id_str || "");
        const wtotal = result.total_number ?? 999;
        setTotal(wtotal);
      } catch (e: any) {
        if (seq !== userBlogSeq.current) return;
        messageApi.error(e?.message || "获取用户推文失败");
      } finally {
        if (seq === userBlogSeq.current) setIsFetching(false);
      }
    },
    [apiClient, isFetching, messageApi],
  );
  
  const getFollowingListData = useCallback(
    async (uid: string, cursor?: string) => {
      if (isFetchingFollowing) return;
      const seq = ++followingSeq.current;
      setIsFetchingFollowing(true);
      setFollowingError(false);
      try {
        const result = await apiClient.getFollowing(uid, cursor);
        if (seq !== followingSeq.current) return;
        if (result.ok === 1 && result.data) {
          const newUsers = result.data.users || [];
          setFollowingList((prev) => (cursor ? [...prev, ...newUsers] : newUsers));
          setFollowingCursor(result.data.cursor || "");
          setFollowingHasLoaded(true);
        } else {
          setFollowingError(true);
          messageApi.error(result.msg || "获取关注列表失败");
        }
      } catch (e: any) {
        if (seq !== followingSeq.current) return;
        setFollowingError(true);
        messageApi.error(e.message || "获取关注列表失败");
      } finally {
        if (seq === followingSeq.current) setIsFetchingFollowing(false);
      }
    },
    [apiClient, isFetchingFollowing, messageApi],
  );

  // 清空列表
  const clearList = useCallback(() => {
    setList([]);
    setHasMore(true);
    setMaxId(0);
    setUserXCursor("");
    setFollowingList([]);
    setFollowingCursor("");
    setFollowingHasLoaded(false);
    setFollowingError(false);
    listRequestSeq.current += 1;
    userBlogSeq.current += 1;
    followingSeq.current += 1;
  }, [setUserXCursor]);

  // 复制
  const copyLink = useCallback(
    (url: string) => {
      navigator.clipboard.writeText(url).then(() => {
        messageApi.success("链接已复制到剪贴板");
      });
    },
    [messageApi],
  );

  // 合并评论展开/收起方法
  const handleToggleComments = useCallback(
    async (
      id: number | string,
      uid: number | string,
      is_retweeted: boolean,
    ) => {
      const citem = list.find(
        (item) => item.id === id || item.retweeted_status?.id === id,
      );
      if (citem?.comments && !is_retweeted) {
        updateList(
          (item) => item.id === id,
          (item) => ({ ...item, comments: undefined }),
        );
        return;
      }
      if (is_retweeted && citem?.retweeted_status?.comments) {
        updateList(
          (item) => item.retweeted_status?.id === id,
          (item) => ({
            ...item,
            retweeted_status: {
              ...item.retweeted_status!,
              comments: undefined,
            },
          }),
        );
        return;
      }
      // Set loading state
      if (is_retweeted) {
        updateList(
          (item) => item.retweeted_status?.id === id,
          (item) => ({
            ...item,
            retweeted_status: {
              ...item.retweeted_status!,
              comments: "loading", // Special value for loading
            },
          }),
        );
      } else {
        updateList(
          (item) => item.id === id,
          (item) => ({ ...item, comments: "loading" }), // Special value for loading
        );
      }
      try {
        const result = await apiClient.getComments(id, uid);
        const comments = Array.isArray(result?.data) ? result.data : [];
        if (is_retweeted) {
          updateList(
            (item) => item.retweeted_status?.id === id,
            (item) => ({
              ...item,
              retweeted_status: {
                ...item.retweeted_status!,
                comments,
              },
            }),
          );
        } else {
          updateList(
            (item) => item.id === id,
            (item) => ({ ...item, comments }),
          );
        }
      } catch (e: any) {
        messageApi.error(e?.message || "获取评论失败");
        if (is_retweeted) {
          updateList(
            (item) => item.retweeted_status?.id === id,
            (item) => ({
              ...item,
              retweeted_status: {
                ...item.retweeted_status!,
                comments: undefined,
              },
            }),
          );
        } else {
          updateList(
            (item) => item.id === id,
            (item) => ({ ...item, comments: undefined }),
          );
        }
      }
    },
    [list, updateList, apiClient, messageApi],
  );

  // 合并长X展开方法
  const handleExpandLongX = useCallback(
    async (id: string | number) => {
      updateList(
        (item) => (item.mblogid ? item.mblogid : item.bid) === id.toString(),
        (item) => ({
          ...item,
          text_raw: item.longTextContent || item.text_raw,
          text: item.longTextContent || item.text,
        }),
      );
    },
    [updateList],
  );

  // 查看博主X
  const getUserBlog = useCallback(
    async (userInfo: xUser) => {
      if (!userInfo) return;
      // 使用 screen_name_raw 而不是 id
      const screenName = userInfo.screen_name_raw || userInfo.screen_name;
      const result = await apiClient.getUserByName(screenName);
      if (result?.ok === 0) {
        messageApi.error(result.msg || "获取用户信息失败");
        return;
      }
      setUserDetail(result.data);
      setUserDetailVisible(true);
    },
    [apiClient, messageApi],
  );

  const getUserByName = useCallback(
    async (username: string) => {
      const result = await apiClient.getUserByName(username);
      if (result?.ok === 0) {
        messageApi.error(result.msg || "获取用户信息失败");
        return;
      }
      setUserDetail(result.data);
      setUserDetailVisible(true);
    },
    [apiClient, messageApi],
  );

  const getMyUserInfo = useCallback(async () => {
    try {
      const result = await apiClient.getMyUserInfo();
      if (result && result.data) {
        setUserDetail(result.data);
        setUserDetailVisible(true);
      }
    } catch (e) {
      console.error(e);
    }
  }, [apiClient]);

  // 关注博主
  const followUser = useCallback(
    async (userInfo?: xUser) => {
      if (!userInfo) return;
      try {
        await apiClient.followUser(userInfo.id);
      } catch (e: any) {
        messageApi.error(e?.message || "关注失败");
        return;
      }
      messageApi.success("关注成功!");
      setUserDetail((prev) =>
        prev && String(prev.id) === String(userInfo.id)
          ? { ...prev, following: true }
          : prev,
      );
      updateList(
        (item) => item.user?.id === userInfo!.id,
        (item) => ({
          ...item,
          user: { ...item.user, following: true } as xUser,
        }),
      );
    },
    [updateList, apiClient, messageApi],
  );

  // 取关博主
  const cancelFollow = useCallback(
    async (userInfo?: xUser) => {
      if (!userInfo) return;
      try {
        await apiClient.cancelFollow(userInfo.id);
      } catch (e: any) {
        messageApi.error(e?.message || "取消关注失败");
        return;
      }
      messageApi.success("取消关注成功!");
      setUserDetail((prev) =>
        prev && String(prev.id) === String(userInfo.id)
          ? { ...prev, following: false }
          : prev,
      );
      updateList(
        (item) => item.user?.id === userInfo!.id,
        (item) => ({
          ...item,
          user: { ...item.user, following: false } as xUser,
        }),
      );
    },
    [updateList, apiClient, messageApi],
  );

  // 搜索
  const getHotSearch = useCallback(async () => {
    const result = await apiClient.getHotSearch();
    return (result.data.realtime || []).slice(0, 20);
  }, [apiClient]);

  const getXSearch = useCallback(
    async (payload: { query: string; cursor?: string; product?: string }) => {
      setIsFetching(true);
      try {
        const result = await apiClient.getXSearch(payload);
        return result;
      } finally {
        setIsFetching(false);
      }
    },
    [apiClient],
  );

  const uploadImage = useCallback(
    async (uploadData: uploadType) => {
      const result = await apiClient.uploadImage(uploadData);
      return result;
    },
    [apiClient],
  );

  // 发送X功能
  const handleSendX = useCallback(
    async (content: xSendParams) => {
      setSendLoading(true);
      try {
        const result = await apiClient.sendX(content);
        if (result?.ok === 0) {
          messageApi.error(result.msg || "发送失败");
          return false;
        }
        messageApi.success("X发送成功!");
        return true;
      } catch (e: any) {
        messageApi.error(e?.message || "发送失败");
        return false;
      } finally {
        setSendLoading(false);
      }
    },
    [apiClient, messageApi],
  );

  // handleCommentOrRepost 评论或转发
  const handleCommentOrRepost = useCallback(
    async (comment: string, item: xItem, type: "comment" | "repost") => {
      if (type === "comment") {
        const obj = {
          comment,
          id: item.id,
          pic_id: "",
          is_repost: 0,
          comment_ori: 0,
          is_comment: 0,
        } as xCommentParams;
        try {
          const created = await apiClient.createComment(obj);
          if (created?.ok === 0) {
            messageApi.error(created.msg || "评论失败");
            return false;
          }
          messageApi.success("评论成功!");
          updateList(
            (i) => i.id === item.id,
            (i) => ({ ...i, comments_count: i.comments_count + 1 }),
          );
          try {
            const result = await apiClient.getMoreComments(item.id, item.user?.id);
            updateList(
              (i) => i.id === item.id,
              (i) => ({
                ...i,
                comments: Array.isArray(result?.data) ? result.data : i.comments,
              }),
            );
          } catch (refreshError: any) {
            messageApi.error(refreshError?.message || "评论已发送，但刷新失败");
          }
          return true;
        } catch (e: any) {
          messageApi.error(e?.message || "评论失败");
          return false;
        }
      }

      if (type === "repost") {
        const obj = {
          comment,
          id: item.id,
          pic_id: "",
          is_repost: 0,
          comment_ori: 0,
          is_comment: 0,
          visible: 0,
          share_id: "",
          screen_name: item.user?.screen_name_raw,
        } as xRepostParams;
        try {
          const created = await apiClient.createRepost(obj);
          if (created?.ok === 0) {
            messageApi.error(created.msg || "转发失败");
            return false;
          }
          messageApi.success("转发成功!");
          return true;
        } catch (e: any) {
          messageApi.error(e?.message || "转发失败");
          return false;
        }
      }
      return false;
    },
    [updateList, apiClient, messageApi],
  );

  // 点赞,取消点赞
  const handleLike = useCallback(
    async (item: xItem, type: "like" | "cancel") => {
      const likeKey = String(item.id);
      if (likeInflight.current.has(likeKey)) return;
      likeInflight.current.add(likeKey);
      setCurItem(item);
      try {
        if (type === "like") {
          const result = await apiClient.setLike(item.id);
          if (result?.ok === 0) {
            messageApi.error(result.msg || "点赞失败");
            return;
          }
          messageApi.success("点赞成功!");
          updateList(
            (i) => i.id === item.id,
            (i) => ({
              ...i,
              attitudes_status: 1,
              attitudes_count: i.attitudes_count + 1,
            }),
          );
        }
        if (type === "cancel") {
          const result = await apiClient.cancelLike(item.id);
          if (result?.ok === 0) {
            messageApi.error(result.msg || "取消点赞失败");
            return;
          }
          messageApi.success("取消点赞成功!");
          updateList(
            (i) => i.id === item.id,
            (i) => ({
              ...i,
              attitudes_status: 0,
              attitudes_count: i.attitudes_count - 1,
            }),
          );
        }
      } catch (e: any) {
        messageApi.error(e?.message || "操作失败");
      } finally {
        likeInflight.current.delete(likeKey);
      }
    },
    [updateList, apiClient, messageApi],
  );

  // 翻译博客
  const handleTranslate = useCallback(
    async (item: any) => {
      updateList(
        (i) => i.id === item.id,
        (i) => ({ ...i, isTranslating: true }),
      );
      try {
        const res = await apiClient.translateTweet(item.id);
        if (res.ok === 1 && res.data) {
          updateList(
            (i) => i.id === item.id,
            (i) => ({ ...i, translatedText: res.data, autoTranslatedText: res.data, isTranslating: false }),
          );
        } else {
          messageApi.error(res.msg || "翻译失败");
          updateList(
            (i) => i.id === item.id,
            (i) => ({ ...i, isTranslating: false }),
          );
        }
      } catch (err) {
        console.error(err);
        updateList(
          (i) => i.id === item.id,
          (i) => ({ ...i, isTranslating: false }),
        );
      }
    },
    [apiClient, updateList, messageApi],
  );

  // 清除翻译 / 切换原文与翻译
  const handleClearTranslation = useCallback(
    (item: xItem) => {
      updateList(
        (i) => i.id === item.id,
        (i) => {
          if (i.translatedText) {
            // 当前显示翻译 → 显示原文
            return { ...i, translatedText: undefined };
          } else if (i.autoTranslatedText) {
            // 当前显示原文但有自动翻译缓存 → 恢复翻译
            return { ...i, translatedText: i.autoTranslatedText };
          }
          return { ...i, translatedText: undefined };
        },
      );
    },
    [updateList],
  );

  return {
    getListData,
    getUserBlogData,
    isFetching,
    list,
    setList,
    total,
    setTotal,
    hasMore,
    setHasMore,
    updateList,
    copyLink,
    clearList,
    handleToggleComments,
    handleExpandLongX,
    curItem,
    setCurItem,
    userDetailVisible,
    setUserDetailVisible,
    userDetail,
    setUserDetail,
    getUserBlog,
    sendLoading,
    setSendLoading,
    handleCommentOrRepost,
    handleLike,
    handleSendX,
    cancelFollow,
    followUser,
    handleTranslate,
    handleClearTranslation,
    userXPage,
    setUserXPage,
    userXCursor,
    setUserXCursor,
    followingList,
    setFollowingList,
    followingCursor,
    setFollowingCursor,
    isFetchingFollowing,
    followingHasLoaded,
    setFollowingHasLoaded,
    followingError,
    setFollowingError,
    getFollowingListData,
    getUserByName,
    getMyUserInfo,
    getHotSearch,
    getXSearch,
    uploadImage,
    messageApi,
  };
};

export default useXAction;
