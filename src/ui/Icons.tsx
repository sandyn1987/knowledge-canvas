import { Box, Link2, Network, Plus } from 'lucide-react';

export function CanvasMark() {
  return <span className="app-mark" aria-hidden="true"><Network size={20} strokeWidth={1.75} /></span>;
}

export function EmptyIllustration() {
  return <div className="empty-illustration" aria-hidden="true">
    <span className="illustration-link"><Link2 size={14} /></span>
    <span className="illustration-card illustration-back"><Box size={15} /><i /><i /></span>
    <span className="illustration-card illustration-front"><Plus size={15} /><i /><i /></span>
  </div>;
}
