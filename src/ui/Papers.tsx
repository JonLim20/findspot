import { cite, PAPERS, reference, type Paper, type PaperId, type Reading } from '../core/papers';

/**
 * Published work to follow up, each with what it is worth reading for. Stands under the description it belongs to.
 * brief puts them all on one line, with the reason in the tip, for places where the description has been read already.
 */
export function Papers({ list, title = 'Read more', brief = false }: { list: Reading[]; title?: string; brief?: boolean }) {
  const once = list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i);
  if (!once.length) return null;
  if (brief)
    return (
      <p class="papers brief">
        <span class="muted">{title}: </span>
        {once.map((x, i) => (
          <span key={x.id}>
            {i > 0 && ', '}
            <PaperLink id={x.id} on={x.on} />
          </span>
        ))}
      </p>
    );
  return (
    <div class="papers">
      <span class="muted">{title}</span>
      <ul>
        {once.map((x) => (
          <li key={x.id}>
            <PaperLink id={x.id} />, {x.on}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PaperLink({ id, on }: { id: PaperId; on?: string }) {
  const p: Paper = PAPERS[id];
  const why = on ? `${on[0].toUpperCase()}${on.slice(1)}. ` : '';
  return (
    <>
      <a href={p.url} target="_blank" rel="noreferrer" data-tip={`${why}${reference(id)} ${p.free ? 'Free to read.' : 'The summary is free. The whole text may need a library.'} Opens in a new tab.`}>
        {cite(id)}
      </a>
      {p.free && !on && <span class="free">free</span>}
    </>
  );
}
