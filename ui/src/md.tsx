import { memo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { img, type Picture } from './api'

interface Props {
  text: string
  /** the bead's resolved pictures, so `![](path)` in the text can show the real file */
  pictures?: readonly Picture[]
  onPicture?: (path: string) => void
}

function match(src: string, pictures: readonly Picture[]): Picture | undefined {
  const clean = decodeURIComponent(src).replace(/^\.\//, '')
  return pictures.find((picture) => picture.ref === clean || picture.ref === src || picture.path.endsWith(`/${clean}`))
}

/** bead text as markdown. links open outside; a picture shows only when the server resolved it */
export const Markdown = memo(function Markdown({ text, pictures = [], onPicture }: Props) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
          img: ({ src, alt }) => {
            const found = typeof src === 'string' ? match(src, pictures) : undefined
            if (!found) return <span className="md-nopic">picture not on this machine: {typeof src === 'string' ? src : alt}</span>
            return (
              <button type="button" className="md-pic" onClick={() => onPicture?.(found.path)}>
                <img src={img(found.path, 720)} alt={alt ?? found.name} loading="lazy" />
              </button>
            )
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
})
