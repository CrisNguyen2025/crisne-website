import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { $createLinkNode, $isLinkNode, LinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link';
import {
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $createHeadingNode, $createQuoteNode, $isHeadingNode, $isQuoteNode, HeadingTagType } from '@lexical/rich-text';
import { $createCodeNode, $isCodeNode } from '@lexical/code';
import { $setBlocksType } from '@lexical/selection';
import {
  $createParagraphNode,
  $createTextNode,
  $findMatchingParent,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_HIGH,
  createCommand,
  ElementFormatType,
  ElementNode,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_MODIFIER_COMMAND,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  REDO_COMMAND,
  TextFormatType,
  UNDO_COMMAND,
} from 'lexical';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Eraser,
  Image as ImageIcon,
  Italic,
  Link,
  List,
  ListOrdered,
  MessageSquare,
  Redo,
  Strikethrough,
  Underline,
  Undo,
} from 'lucide-react';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { $createCalloutNode, $isCalloutNode, CalloutType } from '../../nodes/CalloutNode';
import { getSelectedNode } from '../../utils/getSelectedNode';
import { INSERT_IMAGE_COMMAND } from '../ImagesPlugin';

export const OPEN_LINK_MODAL_COMMAND: LexicalCommand<void> = createCommand('OPEN_LINK_MODAL_COMMAND');

function $resolveToolbarLinkNode(node: LexicalNode): LinkNode | null {
  const linkParent = $findMatchingParent(node, $isLinkNode);
  if ($isLinkNode(linkParent)) return linkParent;
  return $isLinkNode(node) ? node : null;
}

function $applyToolbarLinkUpdate(
  editor: LexicalEditor,
  formattedUrl: string,
  displayText: string,
  trimmedLinkText: string,
  targetLinkKey: string | null,
): void {
  if (targetLinkKey) {
    const existingNode = $getNodeByKey(targetLinkKey);
    if ($isLinkNode(existingNode)) {
      existingNode.setURL(formattedUrl);
      existingNode.setTarget('_blank');
      existingNode.setRel('noopener noreferrer');
      if (displayText !== existingNode.getTextContent()) {
        existingNode.clear();
        existingNode.append($createTextNode(displayText));
      }
      return;
    }
  }

  const linkAttributes = { target: '_blank', rel: 'noopener noreferrer' };
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    const root = $getRoot();
    const linkNode = $createLinkNode(formattedUrl, linkAttributes);
    linkNode.append($createTextNode(displayText));
    const lastChild = root.getLastChild();
    if ($isElementNode(lastChild)) {
      lastChild.append(linkNode);
    } else {
      const p = $createParagraphNode();
      p.append(linkNode);
      root.append(p);
    }
    return;
  }

  if (selection.isCollapsed()) {
    const linkNode = $createLinkNode(formattedUrl, linkAttributes);
    linkNode.append($createTextNode(displayText));
    selection.insertNodes([linkNode]);
    const spaceNode = $createTextNode(' ');
    linkNode.insertAfter(spaceNode);
    spaceNode.select();
    return;
  }

  if (trimmedLinkText && trimmedLinkText !== selection.getTextContent()) {
    const linkNode = $createLinkNode(formattedUrl, linkAttributes);
    linkNode.append($createTextNode(displayText));
    selection.insertNodes([linkNode]);
    return;
  }

  editor.dispatchCommand(TOGGLE_LINK_COMMAND, {
    url: formattedUrl,
    ...linkAttributes,
  });
}

export const BlockTypeToBlockName = {
  paragraph: 'Normal',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  h4: 'Heading 4',
  h5: 'Heading 5',
  h6: 'Heading 6',
  quote: 'Quote',
  code: 'Code Block',
};

export type BlockTypeKey = keyof typeof BlockTypeToBlockName;

export const InitialToolbarState = {
  blockType: 'paragraph' as keyof typeof BlockTypeToBlockName,
  elementFormat: 'left' as ElementFormatType,
  link: false,
  code: false,
  bold: false,
  italic: false,
  strikethrough: false,
  underline: false,
  bulletList: false,
  numberedList: false,
  calloutType: null as CalloutType | null,
};

type ToolbarState = typeof InitialToolbarState;

type Props = {
  editor?: LexicalEditor | null;
  disabled?: boolean;
};

export const ToolbarPlugin = ({ editor: propEditor, disabled }: Props) => {
  const [contextEditor] = useLexicalComposerContext();
  const editor = propEditor || contextEditor;
  const [activeFormats, setActiveFormats] = useState<ToolbarState>(InitialToolbarState);

  const updateToolbar = useCallback(() => {
    const selection = $getSelection();

    if (!$isRangeSelection(selection)) return;

    const node = getSelectedNode(selection);
    const parent = node.getParent();
    const isLink = $isLinkNode(parent) || $isLinkNode(node);

    let matchingParent;
    if ($isLinkNode(parent)) {
      matchingParent = $findMatchingParent(node, parentNode => $isElementNode(parentNode) && !parentNode.isInline());
    }

    let elementFormat: ElementFormatType = 'left';

    if ($isElementNode(matchingParent)) {
      elementFormat = matchingParent.getFormatType();
    } else if ($isElementNode(node)) {
      elementFormat = node.getFormatType();
    } else if (parent) {
      elementFormat = parent.getFormatType() || 'left';
    }

    // Detect block type from cursor position
    let blockType: BlockTypeKey = 'paragraph';
    const anchorNode = selection.anchor.getNode();
    const element = anchorNode.getKey() === 'root' ? anchorNode : $findMatchingParent(anchorNode, e => {
      const p = e.getParent();
      return p !== null && $isElementNode(p) && p.getKey() === 'root';
    });

    if (element !== null) {
      if ($isCodeNode(element)) {
        blockType = 'code';
      } else if ($isHeadingNode(element)) {
        blockType = element.getTag() as BlockTypeKey;
      } else if ($isQuoteNode(element)) {
        blockType = 'quote';
      }
    }

    // Detect list type
    let isBulletList = false;
    let isNumberedList = false;
    const parentList = $findMatchingParent(anchorNode, curr => $isListNode(curr));
    if ($isListNode(parentList)) {
      const listType = parentList.getListType();
      isBulletList = listType === 'bullet';
      isNumberedList = listType === 'number';
    }

    // Detect callout type
    let currentCalloutType: CalloutType | null = null;
    const parentCallout = $findMatchingParent(anchorNode, curr => $isCalloutNode(curr));
    if ($isCalloutNode(parentCallout)) {
      currentCalloutType = parentCallout.getCalloutType();
    }

    setActiveFormats({
      blockType,
      bold: selection.hasFormat('bold'),
      italic: selection.hasFormat('italic'),
      underline: selection.hasFormat('underline'),
      strikethrough: selection.hasFormat('strikethrough'),
      code: selection.hasFormat('code'),
      link: isLink,
      elementFormat,
      bulletList: isBulletList,
      numberedList: isNumberedList,
      calloutType: currentCalloutType,
    });
  }, [setActiveFormats]);

  useEffect(() => {
    if (!editor || disabled) return;

    // Trigger initial updates
    editor.getEditorState().read(updateToolbar);

    return editor.registerUpdateListener(({ editorState }) => {
      editorState.read(updateToolbar);
    });
  }, [editor, disabled, updateToolbar]);

  useEffect(() => {
    if (!editor || disabled) return;

    return editor.registerCommand(
      KEY_ENTER_COMMAND,
      () => {
        queueMicrotask(() => {
          editor.update(() => {
            const selection = $getSelection();
            if (!$isRangeSelection(selection)) return;

            const currentNode = getSelectedNode(selection);
            const currentParent = currentNode.getParent();
            const inList = $isListNode(currentNode) || $isListNode(currentParent);

            // Keep list behavior, reset inline format on new non-list line
            if (inList) return;

            const inlineFormats: TextFormatType[] = ['bold', 'italic', 'underline', 'strikethrough', 'code'];
            for (const format of inlineFormats) {
              if (selection.hasFormat(format)) selection.formatText(format);
            }

            const selectedNode = getSelectedNode(selection);
            const selectedParent = selectedNode.getParent();
            if ($isLinkNode(selectedNode) || $isLinkNode(selectedParent)) {
              editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
            }
          });
        });

        return false;
      },
      1,
    );
  }, [disabled, editor]);

  const formatBlockType = (value: BlockTypeKey) => {
    if (!editor) return;
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        setActiveFormats(prev => ({ ...prev, blockType: value }));
        switch (value) {
          case 'paragraph':
            $setBlocksType(selection, () => $createParagraphNode());
            break;
          case 'quote':
            $setBlocksType(selection, () => $createQuoteNode());
            break;
          case 'code': {
            // Find all selected top-level element nodes to avoid splitting
            const topLevelElements = new Set<ElementNode>();
            const selectedNodes = selection.getNodes();
            selectedNodes.forEach(node => {
              let parent: LexicalNode | null = node;
              while (parent) {
                const parentNode: LexicalNode | null = parent.getParent();
                if (parentNode === null || parentNode.getKey() === 'root') {
                  break;
                }
                parent = parentNode;
              }
              if (parent && $isElementNode(parent)) {
                topLevelElements.add(parent as ElementNode);
              }
            });

            // Extract text lines
            const textLines: string[] = [];
            topLevelElements.forEach(el => {
              textLines.push(el.getTextContent());
            });

            const combinedText = textLines.join('\n');

            // Create one code block node
            const codeNode = $createCodeNode();
            const textNode = $createTextNode(combinedText);
            codeNode.append(textNode);

            // Replace the first element with the code block, delete the rest
            const elementsArray = Array.from(topLevelElements);
            if (elementsArray.length > 0) {
              const firstElement = elementsArray[0];
              firstElement.replace(codeNode);
              for (let i = 1; i < elementsArray.length; i++) {
                elementsArray[i].remove();
              }
            }
            codeNode.select();
            break;
          }
          default:
            $setBlocksType(selection, () => $createHeadingNode(value as HeadingTagType));
        }
      }
    });
  };

  const formatText = (format: TextFormatType): void => {
    if (!editor) return;
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, format);
  };

  const formatAlignment = (alignment: ElementFormatType): void => {
    if (!editor) return;
    editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, alignment);
  };

  const [isLinkModalOpen, setIsLinkModalOpen] = useState<boolean>(false);
  const [linkText, setLinkText] = useState<string>('');
  const [linkUrl, setLinkUrl] = useState<string>('');
  const [isEditingLink, setIsEditingLink] = useState<boolean>(false);
  const [targetLinkKey, setTargetLinkKey] = useState<string | null>(null);

  // Image Upload Modal States
  const [isImageModalOpen, setIsImageModalOpen] = useState<boolean>(false);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [imageAlt, setImageAlt] = useState<string>('');
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingImage(true);
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/upload-image', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        throw new Error('Failed to upload image');
      }

      const data = await res.json();
      if (data.url && editor) {
        editor.dispatchCommand(INSERT_IMAGE_COMMAND, {
          src: data.url,
          altText: imageAlt.trim() || file.name || 'Uploaded image',
          maxWidth: 800,
        });
        setIsImageModalOpen(false);
        setImageUrl('');
        setImageAlt('');
      }
    } catch (err) {
      console.error('Upload image failed:', err);
    } finally {
      setIsUploadingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleInsertImageUrl = () => {
    if (!editor || !imageUrl.trim()) return;
    editor.dispatchCommand(INSERT_IMAGE_COMMAND, {
      src: imageUrl.trim(),
      altText: imageAlt.trim() || 'Image',
      maxWidth: 800,
    });
    setIsImageModalOpen(false);
    setImageUrl('');
    setImageAlt('');
  };

  const openLinkDialog = useCallback(() => {
    if (!editor) return;
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      let text = '';
      let url = '';
      let isExisting = false;
      let key: string | null = null;

      if ($isRangeSelection(selection)) {
        const node = getSelectedNode(selection);
        const targetLink = $resolveToolbarLinkNode(node);
        if (targetLink) {
          isExisting = true;
          url = targetLink.getURL();
          text = targetLink.getTextContent();
          key = targetLink.getKey();
        } else {
          text = selection.getTextContent();
        }
      }

      setLinkText(text);
      setLinkUrl(url);
      setIsEditingLink(isExisting);
      setTargetLinkKey(key);
      setIsLinkModalOpen(true);
    });
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const unregisterModifier = editor.registerCommand(
      KEY_MODIFIER_COMMAND,
      (event) => {
        if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          openLinkDialog();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );

    const unregisterCustom = editor.registerCommand(
      OPEN_LINK_MODAL_COMMAND,
      () => {
        openLinkDialog();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );

    return () => {
      unregisterModifier();
      unregisterCustom();
    };
  }, [editor, openLinkDialog]);

  const handleConfirmLink = () => {
    if (!editor) return;
    let formattedUrl = linkUrl.trim();
    if (!formattedUrl) {
      handleRemoveLink();
      return;
    }

    if (
      !/^https?:\/\//i.test(formattedUrl) &&
      !/^mailto:/i.test(formattedUrl) &&
      !/^tel:/i.test(formattedUrl) &&
      !/^#/i.test(formattedUrl) &&
      !/^\//i.test(formattedUrl)
    ) {
      formattedUrl = 'https://' + formattedUrl;
    }

    const displayText = linkText.trim() || formattedUrl;

    editor.update(() => {
      $applyToolbarLinkUpdate(editor, formattedUrl, displayText, linkText.trim(), targetLinkKey);
    });

    setIsLinkModalOpen(false);
    editor.focus();
  };

  const handleRemoveLink = () => {
    if (!editor) return;
    editor.update(() => {
      if (targetLinkKey) {
        const existingNode = $getNodeByKey(targetLinkKey);
        if ($isLinkNode(existingNode)) {
          const textNode = $createTextNode(existingNode.getTextContent());
          existingNode.replace(textNode);
          return;
        }
      }

      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        const node = getSelectedNode(selection);
        const targetLink = $resolveToolbarLinkNode(node);
        if (targetLink) {
          const textNode = $createTextNode(targetLink.getTextContent());
          targetLink.replace(textNode);
        } else {
          editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
        }
      } else {
        editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
      }
    });

    setIsLinkModalOpen(false);
    editor.focus();
  };

  const [showCalloutMenu, setShowCalloutMenu] = useState(false);

  const insertCallout = (type: CalloutType) => {
    if (!editor) return;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      const anchorNode = selection.anchor.getNode();
      const existingCallout = $findMatchingParent(anchorNode, curr => $isCalloutNode(curr));

      if ($isCalloutNode(existingCallout)) {
        if (existingCallout.getCalloutType() === type) {
          // Toggle off back to normal paragraph
          $setBlocksType(selection, () => $createParagraphNode());
        } else {
          // Switch callout type (e.g. error -> warning)
          existingCallout.setCalloutType(type);
        }
      } else {
        // Convert block(s) into CalloutNode
        $setBlocksType(selection, () => $createCalloutNode(type));
      }

      // Clean up any duplicate or lingering markers like [!error] inside callout text
      const updatedCallout = $findMatchingParent(selection.anchor.getNode(), curr => $isCalloutNode(curr));
      if ($isCalloutNode(updatedCallout)) {
        const firstChild = updatedCallout.getFirstChild();
        if ($isTextNode(firstChild)) {
          const text = firstChild.getTextContent();
          const clean = text.replace(/^\s*(?:\[!(?:success|info|warning|error)\]\s*)+/gi, '');
          if (clean !== text) {
            firstChild.setTextContent(clean);
          }
        }
      }
    });
    setShowCalloutMenu(false);
  };

  const toggleBulletList = () => {
    if (!editor) return;
    if (activeFormats.bulletList) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    }
  };

  const toggleNumberedList = () => {
    if (!editor) return;
    if (activeFormats.numberedList) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    }
  };

  const clearContent = () => {
    if (!editor) return;
    editor.update(() => {
      const root = $getRoot();
      root.clear();
      const p = $createParagraphNode();
      root.append(p);
      p.select();
    });
  };

  if (!editor) {
    return (
      <div className="editor-toolbar flex h-10 w-full items-center justify-center border-b border-border/50 bg-muted/40 px-3 py-1.5 text-xs italic text-muted-foreground select-none">
        Click inside any editor to start formatting content
      </div>
    );
  }

  return (
    <div className='editor-toolbar w-full border-0! border-b! border-border/50!'>
      <select
        aria-label='Block style'
        title='Style'
        onChange={(e) => formatBlockType(e.target.value as BlockTypeKey)}
        value={activeFormats.blockType}
        disabled={disabled}
        className='h-7 w-28 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground outline-none transition-colors hover:border-ring/60 focus-visible:border-ring disabled:opacity-50'
      >
        {Object.entries(BlockTypeToBlockName).map(([value, title]) => (
          <option key={value} value={value}>
            {title}
          </option>
        ))}
      </select>

      <ToolbarButtonGroup>
        <ToolbarButton
          disabled={disabled}
          onClick={() => formatText('bold')}
          active={activeFormats.bold}
          title='Bold'
          shortcut='Ctrl+B'
        >
          <Bold size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          active={activeFormats.italic}
          onClick={() => formatText('italic')}
          title='Italic'
          shortcut='Ctrl+I'
        >
          <Italic size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          active={activeFormats.underline}
          onClick={() => formatText('underline')}
          title='Underline'
          shortcut='Ctrl+U'
        >
          <Underline size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          active={activeFormats.strikethrough}
          onClick={() => formatText('strikethrough')}
          title='Strikethrough'
          shortcut='Ctrl+Shift+X'
        >
          <Strikethrough size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          active={activeFormats.link}
          onClick={openLinkDialog}
          title={activeFormats.link ? 'Edit Link' : 'Insert Link'}
          shortcut='Ctrl+K'
        >
          <Link size={16} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          onClick={() => setIsImageModalOpen(true)}
          title='Insert Image'
        >
          <ImageIcon size={16} />
        </ToolbarButton>
      </ToolbarButtonGroup>

      <ToolbarButtonGroup>
        <ToolbarButton
          disabled={disabled}
          active={activeFormats.bulletList}
          onClick={toggleBulletList}
          title='Bullet List'
        >
          <List size={18} />
        </ToolbarButton>
        <ToolbarButton
          disabled={disabled}
          active={activeFormats.numberedList}
          onClick={toggleNumberedList}
          title='Numbered List'
        >
          <ListOrdered size={18} />
        </ToolbarButton>
      </ToolbarButtonGroup>

      <ToolbarButtonGroup>
        <div className='relative'>
          <ToolbarButton
            disabled={disabled}
            active={!!activeFormats.calloutType}
            onClick={() => setShowCalloutMenu(!showCalloutMenu)}
            title='Callout Box'
          >
            <MessageSquare size={18} />
          </ToolbarButton>
          {showCalloutMenu && (
            <>
              <div className='fixed inset-0 z-40' onClick={() => setShowCalloutMenu(false)} />
              <div className='absolute top-full left-0 z-50 mt-1 flex min-w-40 flex-col gap-0.5 rounded-xl border border-border bg-card p-1.5 shadow-2xl'>
                {(
                  [
                    { type: 'info', label: 'Info', dotClass: 'bg-[var(--callout-info)]' },
                    { type: 'success', label: 'Success', dotClass: 'bg-[var(--callout-success)]' },
                    { type: 'warning', label: 'Warning', dotClass: 'bg-[var(--callout-warning)]' },
                    { type: 'error', label: 'Error', dotClass: 'bg-[var(--callout-error)]' },
                  ] as const
                ).map(({ type, label, dotClass }) => {
                  const isActive = activeFormats.calloutType === type;
                  return (
                    <Button
                      key={type}
                      type='button'
                      variant='ghost'
                      size='sm'
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertCallout(type)}
                      className={cn(
                        'flex h-8 w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer',
                        isActive
                          ? 'bg-muted text-foreground'
                          : 'text-foreground/80 hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      <div className='flex items-center gap-2.5'>
                        <span className={cn('size-2.5 shrink-0 rounded-full', dotClass)} />
                        <span>{label}</span>
                      </div>
                      {isActive && <Check size={14} className='ml-2 shrink-0 text-primary' />}
                    </Button>
                  );
                })}

                {activeFormats.calloutType && (
                  <>
                    <div className='my-1 border-t border-border/50' />
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (!editor) return;
                        editor.update(() => {
                          const selection = $getSelection();
                          if ($isRangeSelection(selection)) {
                            $setBlocksType(selection, () => $createParagraphNode());
                          }
                        });
                        setShowCalloutMenu(false);
                      }}
                      className='flex h-8 w-full items-center justify-start gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive cursor-pointer'
                    >
                      Remove Callout
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </ToolbarButtonGroup>

      <ToolbarButtonGroup>
        <ToolbarButton
          disabled={disabled}
          active={activeFormats.elementFormat === 'left'}
          onClick={() => formatAlignment('left')}
          title='Align Left'
        >
          <AlignLeft size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          active={activeFormats.elementFormat === 'center'}
          onClick={() => formatAlignment('center')}
          title='Align Center'
        >
          <AlignCenter size={18} />
        </ToolbarButton>
        <ToolbarButton
          disabled={disabled}
          active={activeFormats.elementFormat === 'right'}
          onClick={() => formatAlignment('right')}
          title='Align Right'
        >
          <AlignRight size={18} />
        </ToolbarButton>
      </ToolbarButtonGroup>

      <ToolbarButtonGroup>
        <ToolbarButton disabled={disabled} onClick={clearContent} title='Clear Content'>
          <Eraser size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
          title='Undo'
          shortcut='Ctrl+Z'
        >
          <Undo size={18} />
        </ToolbarButton>

        <ToolbarButton
          disabled={disabled}
          onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
          title='Redo'
          shortcut='Ctrl+Y'
        >
          <Redo size={18} />
        </ToolbarButton>
      </ToolbarButtonGroup>

      <Dialog
        open={isLinkModalOpen}
        onClose={() => setIsLinkModalOpen(false)}
        icon={<Link size={18} />}
        title={isEditingLink ? 'Edit Link' : 'Insert Link'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConfirmLink();
          }}
          className='flex flex-col gap-4'
        >
          <div>
            <label className='mb-1.5 block text-xs font-medium text-foreground/80'>
              Text to display
            </label>
            <input
              type='text'
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              placeholder='Text to display'
              autoFocus={!linkText}
              className='h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring'
            />
          </div>

          <div>
            <label className='mb-1.5 block text-xs font-medium text-foreground/80'>
              Link URL <span className='text-destructive'>*</span>
            </label>
            <input
              type='text'
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder='https://example.com'
              autoFocus={!!linkText}
              className='h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring'
            />
          </div>

          <div className='flex items-center justify-between border-t border-border/50 pt-3'>
            {isEditingLink ? (
              <Button
                type='button'
                variant='destructive'
                size='sm'
                onClick={handleRemoveLink}
              >
                Remove link
              </Button>
            ) : (
              <div />
            )}

            <div className='flex items-center gap-2'>
              <Button type='button' variant='outline' size='sm' onClick={() => setIsLinkModalOpen(false)}>
                Cancel
              </Button>
              <Button type='submit' size='sm' disabled={!linkUrl.trim()}>
                {isEditingLink ? 'Save' : 'Insert'}
              </Button>
            </div>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={isImageModalOpen}
        onClose={() => setIsImageModalOpen(false)}
        icon={<ImageIcon size={18} />}
        title='Insert Image'
      >
        <div className='flex flex-col gap-4'>
          <div className='flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border/80 bg-muted/20 p-4 text-center transition-colors hover:border-primary/60'>
            <input
              type='file'
              ref={fileInputRef}
              accept='image/png,image/jpeg,image/jpg,image/webp,image/gif'
              className='hidden'
              onChange={handleFileUpload}
            />
            <div className='mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary'>
              <ImageIcon size={20} />
            </div>
            <p className='mb-0.5 text-xs font-semibold text-foreground'>
              Upload image from your device
            </p>
            <p className='mb-3 text-xs text-muted-foreground'>
              Supports PNG, JPG, WebP, GIF (up to 5MB)
            </p>
            <Button
              type='button'
              size='sm'
              disabled={isUploadingImage}
              onClick={() => fileInputRef.current?.click()}
            >
              {isUploadingImage ? 'Uploading...' : 'Choose File'}
            </Button>
          </div>

          <div className='relative flex items-center justify-center'>
            <div className='w-full border-t border-border/60' />
            <span className='absolute bg-card px-2 text-xs font-semibold uppercase text-muted-foreground'>
              Or via URL
            </span>
          </div>

          <div className='flex flex-col gap-2.5'>
            <div>
              <label className='mb-1 block text-xs font-medium text-foreground/80'>
                Image URL
              </label>
              <input
                type='text'
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder='https://example.com/image.png'
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleInsertImageUrl();
                  }
                }}
                className='h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring'
              />
            </div>
            <div>
              <label className='mb-1 block text-xs font-medium text-foreground/80'>
                Alt Text (Optional)
              </label>
              <input
                type='text'
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
                placeholder='Description of the image'
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleInsertImageUrl();
                  }
                }}
                className='h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring'
              />
            </div>
          </div>

          <div className='flex items-center justify-end gap-2 border-t border-border/50 pt-3'>
            <Button type='button' variant='outline' size='sm' onClick={() => setIsImageModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type='button'
              size='sm'
              disabled={!imageUrl.trim()}
              onClick={handleInsertImageUrl}
            >
              Insert Image
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};

interface ToolbarButtonProps {
  onClick?: () => void;
  title: string;
  shortcut?: string;
  children: React.ReactNode;
  active?: boolean;
  className?: string;
  disabled?: boolean;
}

export function ToolbarButton({
  onClick,
  title,
  shortcut,
  active,
  children,
  className,
  disabled,
}: Readonly<ToolbarButtonProps>) {
  const displayShortcut = React.useMemo(() => {
    if (!shortcut) return null;
    if (typeof window !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform)) {
      return shortcut.replace(/Ctrl\+/g, '⌘').replace(/Shift\+/g, '⇧');
    }
    return shortcut;
  }, [shortcut]);

  const fullTitle = displayShortcut ? `${title} (${displayShortcut})` : title;

  return (
    <Button
      variant='ghost'
      size='icon-sm'
      onMouseDown={(e) => {
        // Prevent losing selection inside the editor
        e.preventDefault();
      }}
      onClick={onClick}
      className={cn(
        'editor-toolbar-button',
        active && 'editor-toolbar-button-active',
        disabled && 'editor-toolbar-button-disabled',
        className,
      )}
      type='button'
      disabled={disabled}
      title={fullTitle}
      aria-label={title}
    >
      {children}
    </Button>
  );
}

export function ToolbarButtonGroup({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className='editor-toolbar-group'>{children}</div>;
}
