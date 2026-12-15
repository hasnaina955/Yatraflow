import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

// #781: profile cards were readable by the whole world (`using (true)`).
// The migration narrows the read to creators for anon, and to own, creator and
// shared-trip cards for a signed-in caller. The definer reader repeats the rule
// because RLS cannot reach it.
const migration = readFileSync('supabase/migrations/20261209c_profile_cards_visibility.sql', 'utf8').replace(/\r\n/g, '\n')
const candidates = readFileSync('supabase/migrations/20261215_profile_card_candidates.sql', 'utf8').replace(/\r\n/g, '\n')
const schema = readFileSync('supabase/schema.sql', 'utf8').replace(/\r\n/g, '\n')

const creator = '10000000-0000-4000-8000-000000000001'
const owner = '10000000-0000-4000-8000-000000000002'
const member = '10000000-0000-4000-8000-000000000003'
const stranger = '10000000-0000-4000-8000-000000000004'
const pastAuthor = '10000000-0000-4000-8000-000000000005'
const commenter = '10000000-0000-4000-8000-000000000006'
const requester = '10000000-0000-4000-8000-000000000007'
const removed = '10000000-0000-4000-8000-000000000008'
const trip = '20000000-0000-4000-8000-000000000001'
const ownerTrip = '20000000-0000-4000-8000-000000000002'

const sorted = (ids: string[]) => [...ids].sort()

describe('profile card visibility (#781)', () => {
  it('drops the world-readable policy and pins the replacement rules', () => {
    expect(migration).toMatch(/drop policy if exists "profile_cards read" on public\.profile_cards;/)
    expect(migration).not.toMatch(/^create policy "profile_cards read"/m)
    // anon: creators only, no trip relationship at all.
    expect(migration).toMatch(/create policy "profile_cards anon read" on public\.profile_cards\s+for select to anon using \(is_creator\);/)
    expect(migration).not.toMatch(/profile_cards anon read[\s\S]{0,200}shares_trip_with/)
    // authenticated: own card, creator cards, shared-trip cards.
    expect(migration).toMatch(/create policy "profile_cards authenticated read" on public\.profile_cards/)
    expect(migration).toMatch(/id = auth\.uid\(\)\s+or is_creator\s+or public\.shares_trip_with\(id\)/)
    // The helper is definer, pinned, and closed to anon.
    expect(migration).toMatch(/create or replace function public\.shares_trip_with\(p_user uuid\)[\s\S]*?security definer[\s\S]*?set search_path = public/)
    expect(migration).toMatch(/revoke all on function public\.shares_trip_with\(uuid\) from public, anon;/)
    expect(migration).toMatch(/grant execute on function public\.shares_trip_with\(uuid\) to authenticated;/)
    // The latest reader can only return the public projection.
    expect(candidates).toContain('returns setof public.profile_cards')
    expect(candidates).toContain('security definer\nset search_path = public')
    expect(candidates).toContain('revoke all on function public.get_public_profile_cards(uuid[]) from public;')
    // The restrictive disabled denial is kept, not redefined.
    expect(migration).not.toMatch(/drop policy if exists "deny disabled" on public\.profile_cards/)
  })

  it('leaves the same rules in schema.sql, the second build path', () => {
    expect(schema).not.toMatch(/create policy "profile_cards read" on public\.profile_cards/)
    expect(schema).toMatch(/create policy "profile_cards anon read" on public\.profile_cards\s+for select to anon using \(is_creator\);/)
    expect(schema).toMatch(/create policy "profile_cards authenticated read" on public\.profile_cards/)
    expect(schema).toMatch(/create or replace function public\.shares_trip_with\(p_user uuid\)/)
    expect(schema).toContain(candidates.split('begin;')[1].split('commit;')[0].trim())
  })

  it('filters the definer reader and the table by the same rule', async () => {
    const db = new PGlite()
    try {
      await db.exec(`
        create schema auth;
        create role anon;
        create role authenticated;
        create function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('test.uid', true), '')::uuid
        $$;
        grant usage on schema public, auth to anon, authenticated;

        create table public.profiles (id uuid primary key, is_disabled boolean not null default false);
        create function public.is_disabled() returns boolean language sql stable security definer set search_path = public as $$
          select exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_disabled)
        $$;
        create table public.trips (id uuid primary key, owner_id uuid not null);
        create table public.trip_members (trip_id uuid, user_id uuid, primary key (trip_id, user_id));
        create table public.trip_join_requests (trip_id uuid, user_id uuid, status text);
        create table public.trip_member_access (trip_id uuid, user_id uuid, state text);
        create table public.activity (trip_id uuid, actor_id uuid);
        create table public.suggestions (trip_id uuid, proposed_by uuid, votes jsonb not null default '[]', comments jsonb not null default '[]');
        create table public.decisions (trip_id uuid, raised_by uuid, votes_by_user_id jsonb not null default '{}', comments jsonb not null default '[]');
        create table public.profile_cards (
          id uuid primary key,
          name text not null,
          avatar_url text,
          is_creator boolean not null default false,
          creator_bio text,
          social_links jsonb not null default '{}',
          creator_available boolean not null default true,
          featured_pub_id text,
          planning_notes text,
          creator_handle text
        );
        grant select on public.profile_cards to anon, authenticated;
        alter table public.profile_cards enable row level security;
        create policy "deny disabled" on public.profile_cards
          as restrictive for all to authenticated using (not public.is_disabled());
      `)
      // Twice: the migration must be re-runnable.
      await db.exec(migration)
      await db.exec(migration)
      await db.exec(candidates)
      await db.exec(candidates)

      await db.exec(`
        insert into public.profiles (id) values
          ('${creator}'), ('${owner}'), ('${member}'), ('${stranger}'),
          ('${pastAuthor}'), ('${commenter}'), ('${requester}'), ('${removed}');
        insert into public.profile_cards (id, name, is_creator) values
          ('${creator}', 'Creator', true),
          ('${owner}', 'Owner', false),
          ('${member}', 'Member', false),
          ('${stranger}', 'Stranger', false),
          ('${pastAuthor}', 'Past author', false),
          ('${commenter}', 'Commenter', false),
          ('${requester}', 'Requester', false),
          ('${removed}', 'Removed member', false);
        insert into public.trips (id, owner_id) values ('${trip}', '${owner}'), ('${ownerTrip}', '${owner}');
        insert into public.trip_members (trip_id, user_id) values
          ('${trip}', '${owner}'), ('${trip}', '${member}');
        -- A removed member keeps an access record, so the owner's Restore list
        -- needs the name after the membership row is gone.
        insert into public.trip_member_access (trip_id, user_id, state) values
          ('${trip}', '${removed}', 'removed');
        -- A pending request on the owner's second trip, decided by the owner.
        insert into public.trip_join_requests (trip_id, user_id, status) values
          ('${ownerTrip}', '${requester}', 'pending');
        -- Two people who left the trip but stay named in its history.
        insert into public.activity (trip_id, actor_id) values ('${trip}', '${pastAuthor}');
        insert into public.suggestions (trip_id, proposed_by, comments) values
          ('${trip}', '${member}', '[{"authorId":"${commenter}"}]');
      `)

      const read = async (role: 'anon' | 'authenticated', uid: string | null, sql: string) => {
        await db.query("select set_config('test.uid', $1, false)", [uid ?? ''])
        await db.exec(`set role ${role}`)
        try {
          return (await db.query<{ id: string }>(sql)).rows.map(row => row.id)
        } finally {
          await db.exec('reset role')
        }
      }
      const tableIds = (uid: string | null) => read(uid ? 'authenticated' : 'anon', uid, 'select id from public.profile_cards')
      const rpcIds = (uid: string | null, ids?: string[]) => {
        const filter = ids ? `array[${ids.map(id => `'${id}'`).join(',')}]::uuid[]` : ''
        return read(uid ? 'authenticated' : 'anon', uid, `select id from public.get_public_profile_cards(${filter})`)
      }

      // anon: the creator card is the only public card.
      expect(sorted(await tableIds(null))).toEqual([creator])
      expect(sorted(await rpcIds(null))).toEqual([creator])

      // owner: own, creator, crew, pending requester, removed member, and history authors.
      expect(sorted(await tableIds(owner))).toEqual(sorted([creator, owner, member, requester, removed, pastAuthor, commenter]))
      expect(sorted(await rpcIds(owner))).toEqual(sorted([creator, owner, member, requester, removed, pastAuthor, commenter]))

      // member: same crew and history, but not the owner-only pending or removed rows.
      expect(sorted(await tableIds(member))).toEqual(sorted([creator, member, owner, pastAuthor, commenter]))

      // stranger: own card and the creator card, nothing else.
      expect(sorted(await tableIds(stranger))).toEqual(sorted([creator, stranger]))

      // Each history source must qualify independently. The owner has no
      // membership on ownerTrip and must not see its history by ownership.
      const [proposer, voter, raiser, ballot, author, crew, hidden] = Array.from(
        { length: 7 }, (_, i) => `abcdef10-0000-4000-8000-00000000000${i}`,
      )
      await db.exec(`
        insert into public.profile_cards (id, name) values
          ('${proposer}', 'Proposer'), ('${voter}', 'Voter'), ('${raiser}', 'Raiser'),
          ('${ballot}', 'Ballot'), ('${author}', 'Author'), ('${crew}', 'Crew'), ('${hidden}', 'Hidden');
        insert into public.trip_members values ('${ownerTrip}', '${crew}');
        insert into public.activity values ('${ownerTrip}', '${hidden}');
        insert into public.trip_join_requests values ('${trip}', '${stranger}', 'rejected');
        insert into public.trip_member_access values ('${trip}', '${stranger}', 'active');
        insert into public.suggestions values
          ('${trip}', '${proposer}', '[{"userId":"${voter}"},{"userId":"bad"}]', 'null'),
          ('${trip}', '${member}', '{}', '[{"authorId":"${hidden.toUpperCase()}"}]');
        insert into public.decisions values
          ('${trip}', '${raiser}', '{"${ballot}":1,"bad":2}', '[{"authorId":"${author}"}]'),
          ('${trip}', '${member}', '["${hidden}"]', 'false');
      `)
      for (const uid of [null, owner, member, stranger, crew, hidden]) {
        const allowed = sorted(await tableIds(uid))
        expect(sorted(await rpcIds(uid))).toEqual(allowed)
        expect(await rpcIds(uid, [])).toEqual([])
        const requested = [creator, owner, crew, requester, removed, hidden, voter, voter, stranger]
        expect(sorted(await rpcIds(uid, requested))).toEqual(allowed.filter(id => requested.includes(id)))
      }
      const visible = sorted(await rpcIds(owner))
      expect(visible).toEqual(sorted([
        creator, owner, member, pastAuthor, commenter, requester, removed, proposer, voter, raiser, ballot, author, crew,
      ]))
      await db.exec(`update public.profiles set is_disabled = true where id = '${member}'`)
      expect(await rpcIds(member)).toEqual([])
      expect(await rpcIds(member, [creator, member])).toEqual([])

      // The helper is not anonymous API.
      await db.query("select set_config('test.uid', '', false)")
      await db.exec('set role anon')
      try {
        await expect(db.query(`select public.shares_trip_with('${member}')`)).rejects.toThrow(/permission denied/i)
      } finally {
        await db.exec('reset role')
      }

      // Guard the performance property without a machine-specific timer.
      // A catalogue read must never run the per-card relationship helper.
      await db.exec(`
        insert into public.profile_cards (id, name)
          select md5(i::text)::uuid, 'Unrelated' from generate_series(1, 5000) i;
        create or replace function public.shares_trip_with(p_user uuid)
        returns boolean language plpgsql stable security definer set search_path = public as $$
        begin
          raise exception 'unexpected per-card check';
        end;
        $$;
      `)
      expect(sorted(await rpcIds(owner))).toEqual(visible)
    } finally {
      await db.close()
    }
  }, 60_000)
})
