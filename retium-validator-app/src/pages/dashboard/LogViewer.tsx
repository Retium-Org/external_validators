import { useState, useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useValidator } from '../../context/ValidatorContext';

export default function LogViewer() {
  const { activeValidator } = useValidator();
  const [logs, setLogs] = useState<string[]>([]);
  const [autoScroll, setAutoScroll] = useState(true);
  const [lineCount, setLineCount] = useState(50);
  const logRef = useRef<HTMLDivElement>(null);

  const validatorId = activeValidator?.wallet_id || null;

  useEffect(() => {
    if (!validatorId) return;

    const poll = async () => {
      try {
        const tail = await invoke<string[]>('read_log_tail', { nLines: lineCount, validatorId });
        setLogs(tail);
      } catch {
        // Node may not be running
      }
    };

    poll();
    const interval = setInterval(poll, 2000);
    return () => clearInterval(interval);
  }, [lineCount, validatorId]);

  useEffect(() => {
    if (autoScroll && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  if (!activeValidator) {
    return <div style={{ color: '#6b7280', padding: '20px' }}>Select a validator from the sidebar.</div>;
  }

  return (
    <div>
      {/* Controls */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '12px',
      }}>
        <div style={{ color: '#9ca3af', fontSize: '13px' }}>
          Live Node Logs ({logs.length} lines)
        </div>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <label style={{ color: '#6b7280', fontSize: '12px' }}>
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              style={{ marginRight: '4px' }}
            />
            Auto-scroll
          </label>
          <select
            value={lineCount}
            onChange={(e) => setLineCount(parseInt(e.target.value))}
            style={{
              padding: '4px 8px',
              backgroundColor: '#1f2937',
              border: '1px solid #374151',
              borderRadius: '4px',
              color: '#d1d5db',
              fontFamily: 'Courier New, monospace',
              fontSize: '12px',
            }}
          >
            <option value={30}>30 lines</option>
            <option value={50}>50 lines</option>
            <option value={100}>100 lines</option>
            <option value={200}>200 lines</option>
          </select>
        </div>
      </div>

      {/* Log output */}
      <div
        ref={logRef}
        style={{
          height: 'calc(100vh - 220px)',
          overflow: 'auto',
          backgroundColor: '#0a0a0a',
          borderRadius: '8px',
          border: '1px solid #374151',
          padding: '12px',
          fontFamily: 'Courier New, monospace',
          fontSize: '12px',
          lineHeight: '1.5',
        }}
      >
        {logs.length === 0 ? (
          <div style={{ color: '#6b7280', textAlign: 'center', paddingTop: '40px' }}>
            No logs available. Start the node to see output here.
          </div>
        ) : (
          logs.map((line, i) => (
            <div
              key={i}
              style={{
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
                color: getLogColor(line),
                padding: '1px 0',
              }}
            >
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function getLogColor(line: string): string {
  if (line.includes('ERROR') || line.includes('FATAL') || line.includes('PANIC')) return '#f87171';
  if (line.includes('WARN')) return '#facc15';
  if (line.includes('INFO')) return '#86efac';
  if (line.includes('DEBUG')) return '#6b7280';
  return '#9ca3af';
}
