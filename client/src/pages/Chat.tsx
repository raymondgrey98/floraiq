import { useState, useEffect, useRef } from 'react'
import { Send, MessageCircle } from 'lucide-react'

interface ChatProps {
  identification?: any
}

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

export default function Chat({ identification }: ChatProps) {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  // Server-issued session id; "new" tells POST /api/chat to create one.
  // Without threading it back, every message spawned a fresh DB session
  // and the assistant never saw prior context.
  const [sessionId, setSessionId] = useState<string>('new')
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (identification) {
      const welcomeMsg: Message = {
        id: '1',
        role: 'assistant',
        content: `Great! I've identified: **${identification.commonNames?.en || identification.scientificName}**. What would you like to know about this plant?`,
        timestamp: new Date()
      }
      setMessages([welcomeMsg])
    }
  }, [identification])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim()) return

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input,
      timestamp: new Date()
    }

    setMessages(prev => [...prev, userMessage])
    setInput('')
    setLoading(true)

    try {
      // The API contract is { message, sessionId } → { reply, sessionId }.
      // Server-side history is DB-backed, so the identification context is
      // folded into the first message of a new session.
      const contextPrefix =
        sessionId === 'new' && identification?.scientificName
          ? `(Context: the user just identified ${identification.scientificName}` +
            `${identification.commonNames?.en ? ` — ${identification.commonNames.en}` : ''}.) `
          : ''

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: contextPrefix + input,
          sessionId
        })
      })

      if (!response.ok) throw new Error('Chat failed')

      const data = await response.json()
      if (data.sessionId) setSessionId(data.sessionId)
      const assistantMessage: Message = {
        id: Date.now().toString(),
        role: 'assistant',
        content: data.reply,
        timestamp: new Date()
      }
      setMessages(prev => [...prev, assistantMessage])
    } catch (err) {
      console.error('Chat error:', err)
      const errorMessage: Message = {
        id: Date.now().toString(),
        role: 'assistant',
        content: 'Sorry, I encountered an error. Please try again.',
        timestamp: new Date()
      }
      setMessages(prev => [...prev, errorMessage])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page-chat">
      <div className="chat-container">
        <div className="chat-header">
          <MessageCircle size={24} />
          <h2>FloraIQ Chat</h2>
        </div>

        <div className="messages-list">
          {messages.length === 0 ? (
            <div className="empty-state">
              <MessageCircle size={48} />
              <p>No messages yet. Ask me anything about plants!</p>
            </div>
          ) : (
            messages.map(msg => (
              <div key={msg.id} className={`message message-${msg.role}`}>
                <div className="message-content">{msg.content}</div>
                <div className="message-time">
                  {msg.timestamp.toLocaleTimeString()}
                </div>
              </div>
            ))
          )}
          {loading && (
            <div className="message message-assistant">
              <div className="typing-indicator">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form onSubmit={sendMessage} className="chat-input-form">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask me about plants..."
            disabled={loading}
            className="chat-input"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="btn btn-primary"
          >
            <Send size={20} />
          </button>
        </form>
      </div>
    </div>
  )
}
