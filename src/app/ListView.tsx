// The same family as the river, as a nested list with the same actions.

import { useMemo, useState } from 'react';
import type { AddKind } from '~/domain/add';
import { fullName, indexFamily, lifespan, type Index } from '~/domain/family';
import { familyList, type ListNode } from '~/domain/list';
import type { Family } from '~/domain/types';
import { AddForm } from './AddForm';
import type { Store } from './store';

const HOW: Record<ListNode['kind'], string> = { birth: '', adoptive: 'adopted', step: 'stepchild', foster: 'foster child', unknown: '' };

type Actions = { index: Index; chosen: string; onOpen?: (id: string) => void; adding: { id: string; kind: AddKind | '' } | null; setAdding: (adding: { id: string; kind: AddKind | '' } | null) => void; store?: Store; onAdded?: (id: string) => void };

export function ListView({ store, index, chosen, onOpen, onAdded }: { store: Store; index: Index; chosen: string; onOpen: (id: string) => void; onAdded: (id: string) => void }) {
  const nodes = useMemo(() => familyList(store.family), [store.family]);
  const [adding, setAdding] = useState<Actions['adding']>(null);
  return (
    <div className='h-full overflow-y-auto px-5 py-8 md:px-10'>
      <h1 className='font-heading text-4xl leading-tight'>{store.family.name}</h1>
      <p className='mt-2 mb-8 max-w-[38rem] text-[0.9375rem]'>Everyone on the river, oldest first. Children are listed under their parents.</p>
      <Branch nodes={nodes} index={index} chosen={chosen} onOpen={onOpen} adding={adding} setAdding={setAdding} store={store} onAdded={onAdded} />
    </div>
  );
}

/** For the page source: names without buttons, before the river is drawn. */
export function PlainList({ family }: { family: Family }) {
  return <Branch nodes={familyList(family)} index={indexFamily(family)} chosen='' adding={null} setAdding={() => {}} />;
}

function Branch({ nodes, ...actions }: { nodes: ListNode[] } & Actions) {
  return (
    <ul className='grid gap-1'>
      {nodes.map((node) => (
        <li key={node.id}>
          <div className='flex flex-wrap items-baseline gap-x-2 py-0.5'>
            <Name id={node.id} {...actions} />
            {HOW[node.kind] ? <span className='text-sm text-muted-foreground'>{HOW[node.kind]}</span> : null}
            {node.repeat ? <span className='text-sm text-muted-foreground'>listed above</span> : null}
            {node.partners.map((partner) => (
              <span key={partner.id} className='flex items-baseline gap-2'>
                <span className='text-sm text-muted-foreground'>and</span>
                <Name id={partner.id} {...actions} />
              </span>
            ))}
            {actions.store?.canEdit && !node.repeat ? (
              <button type='button' className='link text-sm text-muted-foreground hover:text-foreground' aria-expanded={actions.adding?.id === node.id} aria-label={`Add a relative of ${fullName(actions.index.people.get(node.id))}`} onClick={() => actions.setAdding(actions.adding?.id === node.id ? null : { id: node.id, kind: '' })}>
                Add
              </button>
            ) : null}
          </div>
          {actions.adding?.id === node.id && actions.store ? (
            <div className='my-2 max-w-sm border border-border p-4'>
              {actions.adding.kind ? (
                <AddForm key={actions.adding.kind} store={actions.store} index={actions.index} kind={actions.adding.kind} anchorId={node.id} onCancel={() => actions.setAdding(null)} onDone={(id) => (actions.setAdding(null), actions.onAdded?.(id))} />
              ) : (
                <div className='flex flex-wrap gap-2'>
                  {(['parent', 'partner', 'child', 'sibling'] as const).map((kind) => (
                    <button key={kind} type='button' className='border border-border px-3 py-1.5 text-sm font-medium capitalize hover:bg-accent' onClick={() => actions.setAdding({ id: node.id, kind })}>
                      {kind}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
          {node.children.length ? (
            <div className='ml-1.5 border-l border-rule pl-5'>
              <Branch nodes={node.children} {...actions} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Name({ id, index, chosen, onOpen }: Actions & { id: string }) {
  const name = fullName(index.people.get(id));
  const dates = lifespan(index, id);
  return (
    <span className='inline-flex items-baseline gap-2'>
      {onOpen ? (
        <button type='button' aria-current={chosen === id || undefined} className='text-left font-heading text-lg leading-snug hover:underline aria-[current=true]:bg-ochre aria-[current=true]:px-1' onClick={() => onOpen(id)}>
          {name}
        </button>
      ) : (
        name
      )}{' '}
      <span className='text-sm text-muted-foreground tabular-nums'>{dates}</span>
    </span>
  );
}
