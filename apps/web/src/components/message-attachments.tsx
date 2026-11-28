import type { FileUIPart, UIMessage } from 'ai'
import { Paperclip } from 'lucide-react'
import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  AttachmentRemove,
  Attachments,
} from '@/components/ai-elements/attachments'
import { PromptInputButton, usePromptInputAttachments } from '@/components/ai-elements/prompt-input'

/** Limits for one message; the API's body limit is sized for them. */
export const MAX_FILES = 4
export const MAX_FILE_SIZE = 10 * 1024 * 1024

/** The files attached to a sent message, as chips (images show a thumbnail). */
export function MessageAttachments({ message }: { message: UIMessage }) {
  const files = message.parts.filter((part): part is FileUIPart => part.type === 'file')
  if (!files.length) return null
  return (
    <Attachments variant="inline" className="justify-end">
      {files.map((file, i) => (
        <Attachment key={i} data={{ ...file, id: String(i) }}>
          <AttachmentPreview />
          <AttachmentInfo />
        </Attachment>
      ))}
    </Attachments>
  )
}

/** Files picked in the composer, not sent yet; each can be removed. */
export function ComposerAttachments() {
  const attachments = usePromptInputAttachments()
  if (!attachments.files.length) return null
  return (
    <Attachments variant="inline" className="px-3 pt-3">
      {attachments.files.map((file) => (
        <Attachment key={file.id} data={file} onRemove={() => attachments.remove(file.id)}>
          <AttachmentPreview />
          <AttachmentInfo />
          <AttachmentRemove />
        </Attachment>
      ))}
    </Attachments>
  )
}

export function AddAttachmentButton({ disabled }: { disabled?: boolean }) {
  const attachments = usePromptInputAttachments()
  return (
    <PromptInputButton aria-label="Attach files" disabled={disabled} onClick={() => attachments.openFileDialog()}>
      <Paperclip className="size-4" />
    </PromptInputButton>
  )
}
