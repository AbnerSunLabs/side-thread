/*
 * @Author: YangLiwei 1280426581@qq.com
 * @Date: 2025-06-18 15:57:18
 * @LastEditTime: 2025-09-22 13:00:00
 * @LastEditors: YangLiwei 1280426581@qq.com
 * @FilePath: \touchfish\x\src\components\SendXDrawer.tsx
 * Copyright (c) 2025 by YangLiwei, All Rights Reserved.
 * @Description:
 */
import { useRef, useState } from "react";
import { Drawer, Button, Input, Form, Upload } from "antd";
import { SendOutlined, PlusOutlined } from "@ant-design/icons";
import { xSendParams } from "../types";
import { fileToBase64 } from "../utils";
import { uploadType } from "../../../types/x";
import useXAction from "../hooks/useXAction";

interface SendXDrawerProps {
  open: boolean;
  onClose: () => void;
  onSend: (content: xSendParams) => Promise<boolean> | boolean;
  loading?: boolean;
}

const { TextArea } = Input;

// Remove visibility options as they are not used in X

const SendXDrawer: React.FC<SendXDrawerProps> = ({
  open,
  onClose,
  onSend,
  loading = false,
}) => {
  const [form] = Form.useForm();
  const [fileList, setFileList] = useState<any[]>([]);
  const [pictureList, setPictureList] = useState<
    { type: string; pid: string; uid: string }[]
  >([]);
  const { uploadImage, messageApi } = useXAction();
  const draftSeq = useRef(0);
  const uploadingCount = useRef(0);

  const resetDraft = () => {
    draftSeq.current += 1;
    uploadingCount.current = 0;
    form.resetFields();
    setFileList([]);
    setPictureList([]);
  };

  const handleSend = () => {
    if (uploadingCount.current > 0) {
      messageApi.warning("图片还在上传，请稍后再发");
      return;
    }
    form
      .validateFields()
      .then(async (values) => {
        const readyPics = pictureList.filter((item) => item.pid);
        if (readyPics.length !== pictureList.length) {
          messageApi.warning("仍有图片未上传完成");
          return;
        }
        const obj: xSendParams = {
          content: values.content,
          visible: 0 as any,
          vote: "",
          media: "",
          pic_id: JSON.stringify(
            readyPics.map((item) => {
              return {
                type: item.type,
                pid: item.pid,
              };
            }),
          ),
        };
        const ok = await onSend(obj);
        if (ok) resetDraft();
      })
      .catch(() => {
        messageApi.warning("请填写完整信息");
      });
  };

  // 上传图片
  const handleUpload = async (options: any) => {
    const { onSuccess, onError, file } = options;
    const seq = draftSeq.current;
    uploadingCount.current += 1;
    const base64 = await fileToBase64(file);
    const obj = {
      base64,
      name: file.name,
      type: file.type,
      size: file.size,
      uid: file.uid,
    } as uploadType;
    try {
      const result = await uploadImage(obj);
      if (seq !== draftSeq.current) {
        onError(new Error("草稿已关闭"));
        return;
      }
      const picId = result?.data?.pic_id;
      if (!picId) {
        throw new Error("上传失败");
      }
      messageApi.success("上传图片成功!");
      const newPic = {
        type: file.type || "image/png",
        uid: file.uid,
        pid: picId,
      };
      setPictureList((list) => [...list, newPic]);
      onSuccess(result, file);
    } catch (err) {
      if (seq === draftSeq.current) {
        messageApi.error("上传图片失败");
      }
      onError(err as Error);
    } finally {
      if (seq === draftSeq.current) {
        uploadingCount.current = Math.max(0, uploadingCount.current - 1);
      }
    }
  };

  const closeFunc = () => {
    resetDraft();
    onClose();
  };

  return (
    <>
      <Drawer
        getContainer={false}
        title="发布推文 (X)"
        placement="top"
        height={"auto"}
        open={open}
        onClose={closeFunc}
        destroyOnHidden
        styles={{
          body: {
            padding: "16px",
          },
        }}
        extra={
          <Button
            icon={<SendOutlined />}
            loading={loading}
            onClick={handleSend}
          >
            发送
          </Button>
        }
      >
        <Form form={form} layout="vertical" initialValues={{ visible: 0 }}>
          <Form.Item
            label="推文正文"
            name="content"
            rules={[{ required: true, message: "请输入推文内容" }]}
          >
            <TextArea
              rows={4}
              maxLength={1000}
              showCount
              placeholder="此刻你想说点什么..."
              disabled={loading}
              autoSize={{ minRows: 4, maxRows: 4 }}
            />
          </Form.Item>
          <Form.Item label="上传图片">
            <Upload
              listType="picture-card"
              fileList={fileList}
              customRequest={handleUpload}
              onChange={({ fileList: newFileList }) => {
                setFileList(newFileList);
                // 删除pictureList中已被移除的图片
                setPictureList((prevList) => {
                  const remainNames = newFileList.map((f) => f.uid);
                  return prevList.filter((item) =>
                    remainNames.includes(item.uid),
                  );
                });
              }}
              multiple
              maxCount={4}
            >
              {fileList.length >= 4 ? null : (
                <div>
                  <PlusOutlined />
                  <div style={{ marginTop: 8 }}>上传</div>
                </div>
              )}
            </Upload>
          </Form.Item>
        </Form>
      </Drawer>
    </>
  );
};

export default SendXDrawer;
