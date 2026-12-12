// FAMILY: Dar grouped link list (Home records groups and Services card).
// Replaces the stock MediKeep tile grid and "Additional Resources" list.
import { Link } from 'react-router-dom';
import { IconChevronRight } from '@tabler/icons-react';

export function DarLinkRow({ item }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.link}
      className={`dar-link-row${item.quiet ? ' is-quiet' : ''}${item.hint ? '' : ' no-hint'}`}
    >
      <span className="dar-link-disc" aria-hidden="true">
        <Icon size={22} stroke={1.6} />
      </span>
      <span className="dar-link-text">
        <span className="dar-link-name">{item.title}</span>
        {item.hint ? <span className="dar-link-hint">{item.hint}</span> : null}
      </span>
      <IconChevronRight
        className="dar-link-chev"
        size={20}
        stroke={1.6}
        aria-hidden="true"
      />
    </Link>
  );
}

export default function DarLinkGroup({ title, items, className = '' }) {
  return (
    <section className={`dar-link-group ${className}`.trim()}>
      <h3 className="dar-link-group-title">{title}</h3>
      <div className="dar-link-list">
        {items.map(item => (
          <DarLinkRow key={item.link} item={item} />
        ))}
      </div>
    </section>
  );
}
