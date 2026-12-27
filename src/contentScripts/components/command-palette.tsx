import * as Dialog from '@radix-ui/react-dialog'
import { Command } from 'cmdk'
import { useEffect, useState } from 'react'

import type React from 'react'

export interface CommandDefinition {
  id: string
  title: string
  run: () => void
}

export function CommandPalette(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState('')
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null)
  const commands: CommandDefinition[] = [
    {
      id: 'hello-world',
      title: 'Hello World',
      run: () => setResult('Hello from aiflow.'),
    },
  ]

  useEffect(() => {
    const isMac = navigator.userAgent.includes('Mac')
    const onKeyDown = (event: KeyboardEvent) => {
      const hasExactPrimaryModifier = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
      if (hasExactPrimaryModifier && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        setOpen(current => !current)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal container={portalContainer}>
          <Dialog.Content className="aiflow-dialog" aria-describedby={undefined}>
            <Dialog.Title className="aiflow-title">aiflow</Dialog.Title>
            <Command>
              <Command.Input aria-label="Search commands" placeholder="Search commands..." />
              <Command.List aria-label="Commands">
                <div role="status" aria-label="Command status">
                  <Command.Empty>No commands found.</Command.Empty>
                </div>
                {commands.map(command => (
                  <Command.Item key={command.id} value={command.title} onSelect={command.run}>
                    {command.title}
                  </Command.Item>
                ))}
              </Command.List>
              <p className="aiflow-result" role="status" aria-label="Command result">{result}</p>
            </Command>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="aiflow-portal" ref={setPortalContainer} />
    </>
  )
}
