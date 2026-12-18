import React from 'react';
import {
  Bold, Italic, Heading1, Heading2, Heading3,
  Quote, Code, Link, List, ListOrdered, Table, Image,
  Strikethrough, Minus, CheckSquare, Terminal,
  Highlighter, Sigma, Variable, Activity, GitGraph,
  Undo, Redo,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { IconButton, Tooltip } from './ui';

interface MarkdownToolbarProps {
  onInsert: (prefix: string, suffix?: string) => void;
  onImageUpload?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  className?: string;
}

interface ToolDef {
  id: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  label: string;
  prefix: string;
  suffix?: string;
  isUpload?: boolean;
  desc?: string;
}

const TOOL_GROUPS: ToolDef[][] = [
  [
    { id: 'h1', icon: Heading1, label: '一级标题', prefix: '# ', suffix: '', desc: '一级标题（#）' },
    { id: 'h2', icon: Heading2, label: '二级标题', prefix: '## ', suffix: '', desc: '二级标题（##）' },
    { id: 'h3', icon: Heading3, label: '三级标题', prefix: '### ', suffix: '', desc: '三级标题（###）' },
  ],
  [
    { id: 'bold', icon: Bold, label: '加粗', prefix: '**', suffix: '**', desc: '粗体文本（Ctrl+B）' },
    { id: 'italic', icon: Italic, label: '斜体', prefix: '*', suffix: '*', desc: '斜体文本（Ctrl+I）' },
    { id: 'strike', icon: Strikethrough, label: '删除线', prefix: '~~', suffix: '~~', desc: '删除线文本' },
    { id: 'highlight', icon: Highlighter, label: '高亮', prefix: '==', suffix: '==', desc: '文本高亮（==）' },
  ],
  [
    { id: 'quote', icon: Quote, label: '引用', prefix: '> ', suffix: '', desc: '引用块' },
    { id: 'inline-code', icon: Terminal, label: '行内代码', prefix: '`', suffix: '`', desc: '行内代码' },
    { id: 'code-block', icon: Code, label: '代码块', prefix: '```\n', suffix: '\n```', desc: '多行代码块' },
    { id: 'math-inline', icon: Sigma, label: '行内公式', prefix: '$', suffix: '$', desc: 'KaTeX 行内公式' },
    { id: 'math-block', icon: Variable, label: '块级公式', prefix: '$$\n', suffix: '\n$$', desc: '块级数学公式' },
    { id: 'mermaid', icon: Activity, label: 'Mermaid', prefix: '```mermaid\n', suffix: '\n```', desc: 'Mermaid 流程图/时序图' },
    { id: 'mermaid-mindmap', icon: GitGraph, label: '树状图', prefix: '```mermaid\nmindmap\n  root\n    A\n    B\n', suffix: '\n```', desc: 'Mermaid 脑图' },
  ],
  [
    { id: 'link', icon: Link, label: '插入链接', prefix: '[', suffix: '](url)', desc: '插入超链接（Ctrl+K）' },
    { id: 'image', icon: Image, label: '插入图片', prefix: '![', suffix: '](url)', isUpload: true, desc: '上传/插入图片' },
    { id: 'ul', icon: List, label: '无序列表', prefix: '- ', suffix: '', desc: '无序列表' },
    { id: 'ol', icon: ListOrdered, label: '有序列表', prefix: '1. ', suffix: '', desc: '有序列表' },
    { id: 'task', icon: CheckSquare, label: '任务列表', prefix: '- [ ] ', suffix: '', desc: '任务列表' },
    { id: 'table', icon: Table, label: '插入表格', prefix: '| 标题 | 标题 |\n| --- | --- |\n| 内容 | 内容 |', desc: '插入 Markdown 表格' },
    { id: 'hr', icon: Minus, label: '分割线', prefix: '\n---\n', suffix: '', desc: '水平分割线' },
  ],
];

/** 纸墨格式工具栏：30×30 图标按钮 + Tooltip + 分组发丝分隔；窄屏可横向滚动。 */
export const MarkdownToolbar: React.FC<MarkdownToolbarProps> = ({
  onInsert,
  onImageUpload,
  onUndo,
  onRedo,
  className,
}) => {
  return (
    <div
      role="toolbar"
      aria-label="格式工具栏"
      className={cn(
        'flex h-[46px] flex-none items-center gap-0.5 overflow-x-auto overflow-y-hidden border-b border-line bg-paper px-3',
        className,
      )}
    >
      {TOOL_GROUPS.map((group, groupIndex) => (
        <React.Fragment key={groupIndex}>
          {groupIndex > 0 ? <span className="mx-1.5 h-4 w-px shrink-0 bg-line" aria-hidden="true" /> : null}
          {group.map((tool) => {
            const Icon = tool.icon;
            return (
              <Tooltip key={tool.id} content={tool.desc || tool.label}>
                <IconButton
                  size="md"
                  aria-label={tool.label}
                  title={tool.desc || tool.label}
                  data-toolbar-id={tool.id}
                  onClick={() => {
                    if (tool.isUpload && onImageUpload) {
                      onImageUpload();
                    } else {
                      onInsert(tool.prefix, tool.suffix);
                    }
                  }}
                  className="h-9 w-9 shrink-0 [&_svg]:size-5"
                >
                  <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                </IconButton>
              </Tooltip>
            );
          })}
        </React.Fragment>
      ))}
      {(onUndo || onRedo) && (
        <>
          <span className="min-w-[4px] flex-1" aria-hidden="true" />
          <span className="mx-1.5 h-4 w-px shrink-0 bg-line" aria-hidden="true" />
          {onUndo ? (
            <Tooltip content="撤销（Ctrl+Z）">
              <IconButton
                size="md"
                aria-label="撤销"
                title="撤销（Ctrl+Z）"
                data-toolbar-id="undo"
                onClick={onUndo}
                className="h-9 w-9 shrink-0 [&_svg]:size-5"
              >
                <Undo size={20} strokeWidth={1.9} aria-hidden="true" />
              </IconButton>
            </Tooltip>
          ) : null}
          {onRedo ? (
            <Tooltip content="重做（Ctrl+Y）">
              <IconButton
                size="md"
                aria-label="重做"
                title="重做（Ctrl+Y）"
                data-toolbar-id="redo"
                onClick={onRedo}
                className="h-9 w-9 shrink-0 [&_svg]:size-5"
              >
                <Redo size={20} strokeWidth={1.9} aria-hidden="true" />
              </IconButton>
            </Tooltip>
          ) : null}
        </>
      )}
    </div>
  );
};
