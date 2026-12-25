/*
 * @Author: YangLiwei 1280426581@qq.com
 * @Date: 2025-07-23 13:59:10
 * @LastEditTime: 2025-09-24 15:31:58
 * @LastEditors: YangLiwei 1280426581@qq.com
 * @FilePath: \touchfish\x\src\components\SearchDrawer.tsx
 * Copyright (c) 2025 by YangLiwei, All Rights Reserved.
 * @Description:
 */
import { Drawer, Button, Input, Form, Empty, Divider } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { motion } from "framer-motion";
import InfiniteScroll from "react-infinite-scroll-component";
import { useEffect, useCallback, memo, useMemo, useRef, useState } from "react";
import { xItem, xUser } from "../../../types/x";
import XCard from "./XCard";
import useXAction, { mergeUniqueXItems } from "../hooks/useXAction";
import { loaderFunc } from "../utils/loader";

// Component Props
interface SearchDrawerProps {
  open: boolean;
  onClose: () => void;
  showImg?: boolean;
  getUserBlog: (user: xUser) => void;
  initialKeyword?: string;
  onTopicClick: (topic: string) => void;
  getUserByName: (username: string) => void;
  onTranslate?: (item: xItem) => void;
  onClearTranslation?: (item: xItem) => void;
}

// Extracted and Memoized SearchList Component
const SearchList = memo(
  ({ xs, loading, getUserBlog, hasMore, loadMore, ...xCardProps }: any) => {
    if (loading && xs.length === 0) {
      return loaderFunc();
    }

    if (!Array.isArray(xs) || xs.length === 0) {
      return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />;
    }

    // Render X list with InfiniteScroll
    return (
      <InfiniteScroll
        dataLength={xs.length}
        next={loadMore}
        hasMore={hasMore}
        loader={loaderFunc()}
        endMessage={<Divider plain>没有了🤐</Divider>}
        scrollableTarget="scrollableSearchDiv"
      >
        {xs.map((item: any) => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4 }}
          >
            <XCard item={item} onUserClick={getUserBlog} {...xCardProps} isH5 />
          </motion.div>
        ))}
      </InfiniteScroll>
    );
  },
);

// Main Drawer Component
const SearchDrawer: React.FC<SearchDrawerProps> = ({
  open,
  onClose,
  showImg,
  getUserBlog,
  initialKeyword,
  onTopicClick,
  getUserByName,
  onTranslate: parentOnTranslate,
  onClearTranslation: parentOnClearTranslation,
}) => {
  const [form] = Form.useForm();

  const {
    list: searchResults,
    setList: setSearchResults,
    isFetching: loading,
    userXCursor: cursor,
    setUserXCursor: setCursor,
    hasMore,
    setHasMore,
    clearList: clear,
    copyLink,
    handleToggleComments,
    handleExpandLongX,
    handleCommentOrRepost,
    handleLike,
    cancelFollow,
    followUser,
    getXSearch,
    handleTranslate,
    handleClearTranslation,
  } = useXAction();

  const [submittedQuery, setSubmittedQuery] = useState("");
  const searchSeq = useRef(0);

  const handleSearch = useCallback(
    async (isLoadMore = false, keywordOverride?: string) => {
      if (loading && isLoadMore) return;
      const seq = ++searchSeq.current;
      try {
        const keyword = keywordOverride?.trim();
        const values = keyword ? null : await form.validateFields();
        const finalKeyword = isLoadMore
          ? submittedQuery
          : keyword || values?.keyword?.trim();
        if (!finalKeyword) return;

        if (!isLoadMore) {
          clear();
          setSubmittedQuery(finalKeyword);
        }

        const currentCursor = isLoadMore ? cursor : undefined;
        setHasMore(false);

        const result = await getXSearch({
          query: finalKeyword,
          cursor: currentCursor,
        });
        if (seq !== searchSeq.current) return;

        if (result && result.ok !== 0 && result.statuses) {
          const newStatuses = result.statuses || [];
          if (isLoadMore) {
            setSearchResults((prev) => mergeUniqueXItems(prev, newStatuses));
          } else {
            setSearchResults(newStatuses);
          }

          const nextCursor = result.max_id_str;
          setCursor(nextCursor || "");
          setHasMore(!!nextCursor && newStatuses.length > 0);
        } else {
          setHasMore(false);
        }
      } catch (error) {
        if (seq !== searchSeq.current) return;
        console.error(error);
      }
    },
    [loading, form, cursor, getXSearch, setCursor, setHasMore, clear, setSearchResults, submittedQuery],
  );

  useEffect(() => {
    if (open && initialKeyword) {
      const currentVal = form.getFieldValue("keyword");
      if (currentVal !== initialKeyword) {
        form.setFieldsValue({ keyword: initialKeyword });
        handleSearch(false, initialKeyword);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKeyword, open, form]);

  const closeFunc = useCallback(() => {
    searchSeq.current += 1;
    form.resetFields();
    setSubmittedQuery("");
    clear();
    onClose();
  }, [form, clear, onClose]);

  const xCardProps = useMemo(
    () => ({
      onFollow: followUser,
      cancelFollow: cancelFollow,
      onExpandLongX: handleExpandLongX,
      onToggleComments: handleToggleComments,
      showActions: false,
      onCopyLink: copyLink,
      onCommentOrRepost: handleCommentOrRepost,
      onLikeOrCancelLike: handleLike,
      showImg,
      getUserByName,
      onTopicClick,
      onTranslate: handleTranslate || parentOnTranslate,
      onClearTranslation: handleClearTranslation || parentOnClearTranslation,
    }),
    [
      followUser,
      cancelFollow,
      handleExpandLongX,
      handleToggleComments,
      copyLink,
      handleCommentOrRepost,
      handleLike,
      showImg,
      getUserByName,
      onTopicClick,
      handleTranslate,
      handleClearTranslation,
      parentOnTranslate,
      parentOnClearTranslation,
    ],
  );

  return (
    <>
      <Drawer
        getContainer={false}
        zIndex={2100}
        title="X 搜索"
        placement="bottom"
        height={searchResults.length > 0 ? "calc(100vh - 150px)" : "auto"}
        open={open}
        onClose={closeFunc}
        destroyOnHidden
        styles={{
          body: {
            padding: "0 5px",
          },
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            label={false}
            name="keyword"
            rules={[{ required: true, message: "请输入搜索关键词" }]}
          >
            <Input.Search
              placeholder="请输入搜索关键词"
              disabled={loading}
              variant="filled"
              onPressEnter={() => handleSearch()}
              onSearch={() => handleSearch()}
              style={{
                marginTop: "10px",
              }}
              enterButton={
                <Button
                  icon={<SearchOutlined />}
                  loading={loading}
                  type="primary"
                >
                  搜索
                </Button>
              }
            />
          </Form.Item>
        </Form>
        <div
          id="scrollableSearchDiv"
          style={{
            height: searchResults.length > 0 ? "calc(100vh - 260px)" : "auto",
            overflow: "auto",
            padding: "0 5px",
          }}
        >
          <SearchList
            xs={searchResults}
            loading={loading}
            getUserBlog={getUserBlog}
            hasMore={hasMore}
            loadMore={() => handleSearch(true)}
            {...xCardProps}
          />
        </div>
      </Drawer>
    </>
  );
};

export default SearchDrawer;
