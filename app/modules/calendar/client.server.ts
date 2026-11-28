export interface GoogleTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
}

type FetchImpl = typeof fetch;

export async function exchangeCodeForTokens(
  code: string, redirectUri: string, clientId: string, clientSecret: string, now = new Date(), fetchImpl: FetchImpl = fetch,
): Promise<GoogleTokens> {
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!res.ok) throw new Error("Google token exchange failed: " + res.status);
  const body = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: new Date(now.getTime() + body.expires_in * 1000) };
}

export async function refreshAccessToken(
  refreshToken: string, clientId: string, clientSecret: string, now = new Date(), fetchImpl: FetchImpl = fetch,
): Promise<GoogleTokens> {
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" }),
  });
  if (!res.ok) throw new Error("Google token refresh failed: " + res.status);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  return { accessToken: body.access_token, expiresAt: new Date(now.getTime() + body.expires_in * 1000) };
}

export interface CalendarEventInput {
  summary: string;
  description?: string;
  startAt: Date;
  endAt: Date;
  timezone: string;
}

export async function createCalendarEvent(accessToken: string, calendarId: string, event: CalendarEventInput, fetchImpl: FetchImpl = fetch): Promise<string> {
  const res = await fetchImpl(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      summary: event.summary, description: event.description,
      start: { dateTime: event.startAt.toISOString(), timeZone: event.timezone },
      end: { dateTime: event.endAt.toISOString(), timeZone: event.timezone },
    }),
  });
  if (!res.ok) throw new Error("Google Calendar event creation failed: " + res.status);
  const body = (await res.json()) as { id: string };
  return body.id;
}

export async function deleteCalendarEvent(accessToken: string, calendarId: string, eventId: string, fetchImpl: FetchImpl = fetch): Promise<void> {
  const res = await fetchImpl(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  // Already-gone is a successful delete from the caller's perspective, not a failure.
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error("Google Calendar event deletion failed: " + res.status);
}
