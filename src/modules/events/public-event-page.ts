import { ActionStatus, EventStatus, Prisma } from '../../generated/prisma/client';
import type { Action, Event } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma.service';

type ActionDates = 'startDate' | 'endDate' | 'createdAt' | 'updatedAt' | 'canceledAt' | 'closedAt';
type CatalogAction = Omit<Action, ActionDates> & {
  [Field in ActionDates]: null extends Action[Field] ? string | null : string;
};
type CatalogRow = Event & {
  coverEventId: string | null;
  placeholder: string | null;
  organizer: { id: string; email: string };
  actions: CatalogAction[];
  total: bigint;
};

export const PUBLIC_EVENT_STATUSES: EventStatus[] = [EventStatus.PUBLICADO, EventStatus.EM_ANDAMENTO, EventStatus.ENCERRADO];

// Prisma stores UTC in columns of type timestamp without time zone. Values
// inside the action JSON need explicit UTC decoding to match typed Prisma reads.
function readAction(action: CatalogAction): Action {
  return {
    ...action,
    startDate: new Date(`${action.startDate}Z`),
    endDate: new Date(`${action.endDate}Z`),
    createdAt: new Date(`${action.createdAt}Z`),
    updatedAt: new Date(`${action.updatedAt}Z`),
    canceledAt: action.canceledAt ? new Date(`${action.canceledAt}Z`) : null,
    closedAt: action.closedAt ? new Date(`${action.closedAt}Z`) : null,
  };
}

export async function readPublicEventPage(prisma: PrismaService, offset: number, limit: number) {
  const statuses = Prisma.join(PUBLIC_EVENT_STATUSES.map(status => Prisma.sql`${status}::"EventStatus"`));
  // The total and the page use a single snapshot. Repeating the count on
  // the empty page via LEFT JOIN keeps out-of-range pagination meaningful.
  const rows = await prisma.$queryRaw<Array<CatalogRow | { id: null; total: bigint }>>`
    WITH public_events AS NOT MATERIALIZED (
      SELECT * FROM "Event" WHERE "status" IN (${statuses})
    ), page AS (
      SELECT * FROM public_events ORDER BY "startDate", "id" OFFSET ${offset} LIMIT ${limit}
    )
    SELECT page.*, totals.total,
      cover."eventId" AS "coverEventId", cover.placeholder,
      jsonb_build_object('id', organizer.id, 'email', organizer.email) AS organizer,
      COALESCE(action_page.items, '[]'::jsonb) AS actions
    FROM (SELECT COUNT(*) AS total FROM public_events) totals
    LEFT JOIN page ON true
    LEFT JOIN "User" organizer ON organizer.id = page."organizerId"
    LEFT JOIN "EventCover" cover ON cover."eventId" = page.id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(action ORDER BY action."startDate", action.id) AS items
      FROM "Action" action
      WHERE action."eventId" = page.id AND action.status <> ${ActionStatus.CANCELADA}::"ActionStatus"
    ) action_page ON true
    ORDER BY page."startDate", page.id
  `;

  const data = rows.filter((row): row is CatalogRow => row.id !== null)
    .map(({ coverEventId, placeholder, actions, total: _, ...event }) => ({
      ...event,
      cover: coverEventId ? { eventId: coverEventId, placeholder } : null,
      actions: actions.map(readAction),
    }));
  return [data, Number(rows[0]?.total ?? 0)] as const;
}
