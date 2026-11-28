import type { PrismaClient } from "@prisma/client";

/** The unguessable cancelToken is the authorization credential for one appointment — there's no
 * authenticated session on this path, so access control is entirely "do you have the token". */
export async function resolveAppointmentByToken(client: PrismaClient, token: string) {
  if (!/^[a-zA-Z0-9-]{20,100}$/.test(token)) return null;
  return client.appointment.findUnique({
    where: { cancelToken: token },
    select: {
      id: true, workspaceId: true, startAt: true, endAt: true, status: true, customerName: true,
      offering: { select: { title: true } },
      professional: { select: { firstName: true, lastName: true } },
      site: { select: { name: true, timezone: true } },
    },
  });
}
