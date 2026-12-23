import { ReactNode, useEffect } from 'react';
import { Gift, X } from 'lucide-react';

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand--compact' : ''}`}>
      <span className="brand__mark"><Gift size={18} strokeWidth={1.7} /></span>
      <span>VelvetWish</span>
    </div>
  );
}

export function Modal({ open, onClose, children, className = '' }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = old; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e: any) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true">
        <button className="icon-btn modal__close" onClick={onClose} aria-label="Закрыть"><X size={20} /></button>
        {children}
      </div>
    </div>
  );
}

export function Loader({ label = 'Загружаем магию…' }: { label?: string }) {
  return <div className="loader"><span className="loader__orb" /><span>{label}</span></div>;
}

export function PageMessage({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="page-message"><div className="page-message__spark">✦</div><h2>{title}</h2><p>{text}</p>{action}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span className="field__label">{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
