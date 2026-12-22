import { cite, PAPERS, reference, type Paper, type PaperId, type Reading } from '../core/papers';

/** Published work to follow up, each with what it is worth reading for. Stands under the description it belongs to. */
export function Papers({ list, title = 'Read more' }: { list: Reading[]; title?: string }) {
  const once = list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i);
  if (!once.length) return null;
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

export function PaperLink({ id }: { id: PaperId }) {
  const p: Paper = PAPERS[id];
  return (
    <>
      <a href={p.url} target="_blank" rel="noreferrer" data-tip={`${reference(id)} ${p.free ? 'Free to read.' : 'The summary is free. The whole text may need a library.'} Opens in a new tab.`}>
        {cite(id)}
      </a>
      {p.free && (
        <span class="free">
          free
        </span>
      )}
    </>
  );
}
