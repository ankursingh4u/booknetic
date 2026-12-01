import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { Page, Card, BlockStack, InlineStack, Text, Button, Badge, EmptyState } from "@shopify/polaris";
import { useState } from "react";
import { requireWorkspace } from "../core/auth/admin.server";
import { ensureDefaultSiteAndProfessional } from "../modules/catalog/bootstrap.server";
import { CatalogError, createOffering, listOfferings, setOfferingActive, updateOffering } from "../modules/catalog/offerings.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  await ensureDefaultSiteAndProfessional(db, workspace.id);
  const [offerings, sites, professionals] = await Promise.all([
    listOfferings(db),
    db.site.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.professional.findMany({ where: { active: true }, select: { id: true, firstName: true, lastName: true }, orderBy: { firstName: "asc" } }),
  ]);
  const links = await db.offeringProfessional.findMany({ select: { offeringId: true, professionalId: true } });
  const linkedByOffering = new Map<string, string[]>();
  for (const link of links) linkedByOffering.set(link.offeringId, [...(linkedByOffering.get(link.offeringId) ?? []), link.professionalId]);
  return { offerings, sites, professionals, linkedByOffering: Object.fromEntries(linkedByOffering) };
}

export async function action({ request }: ActionFunctionArgs) {
  const { db, workspace } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "save");
  const id = form.get("id") ? String(form.get("id")) : undefined;
  try {
    if (intent === "archive" || intent === "restore") {
      if (!id) throw new CatalogError("Choose an offering first.");
      await setOfferingActive(db, id, intent === "restore");
      return { ok: true };
    }
    const input = {
      siteId: String(form.get("siteId") ?? ""),
      title: String(form.get("title") ?? ""),
      slug: String(form.get("slug") ?? ""),
      description: String(form.get("description") ?? ""),
      durationMin: Number(form.get("durationMin")),
      bufferBefore: Number(form.get("bufferBefore") || 0),
      bufferAfter: Number(form.get("bufferAfter") || 0),
      capacity: Number(form.get("capacity") || 1),
      priceCents: Number(form.get("priceCents") || 0),
      minNoticeHours: Number(form.get("minNoticeHours") || 1),
      maxAdvanceDays: Number(form.get("maxAdvanceDays") || 60),
      professionalIds: form.getAll("professionalIds").map(String),
    };
    const offering = id ? await updateOffering(db, id, input) : await createOffering(db, workspace.id, input);
    return { ok: true, offering };
  } catch (error) {
    if (error instanceof CatalogError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function Catalog() {
  const { offerings, sites, professionals, linkedByOffering } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = offerings.find((o) => o.id === editingId) as Record<string, unknown> | undefined;
  const linkedIds = editing ? linkedByOffering[editing.id as string] ?? [] : [];

  return <Page title="Events/Services">
    <BlockStack gap="400">
      {actionData && !actionData.ok ? <Card><Text as="p" tone="critical">{actionData.error}</Text></Card> : null}

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">{editing ? "Edit offering" : "New offering"}</Text>
          {sites.length === 0 ? <EmptyState heading="No sites yet" image="">
            <p>A default site is created automatically the first time you open this page.</p>
          </EmptyState> : <Form method="post" className="bkn-form" key={editing?.id as string ?? "new"} onSubmit={() => setEditingId(null)}>
            <input type="hidden" name="id" value={editing?.id as string ?? ""} />
            <div className="bkn-field"><label htmlFor="title">Title</label>
              <input id="title" name="title" defaultValue={editing?.title as string} required /></div>
            <div className="bkn-field"><label htmlFor="slug">URL name (slug)</label>
              <input id="slug" name="slug" defaultValue={editing?.slug as string} pattern="[a-z0-9]+(-[a-z0-9]+)*" required />
              <span>Lowercase letters, numbers, and hyphens only.</span></div>
            <div className="bkn-field"><label htmlFor="description">Description</label>
              <textarea id="description" name="description" defaultValue={editing?.description as string ?? ""} /></div>
            <div className="bkn-form-grid">
              <div className="bkn-field"><label htmlFor="durationMin">Duration (minutes)</label>
                <input id="durationMin" name="durationMin" type="number" min={1} defaultValue={String(editing?.durationMin ?? 30)} required /></div>
              <div className="bkn-field"><label htmlFor="capacity">Capacity</label>
                <input id="capacity" name="capacity" type="number" min={1} defaultValue={String(editing?.capacity ?? 1)} /></div>
              <div className="bkn-field"><label htmlFor="priceCents">Price (cents)</label>
                <input id="priceCents" name="priceCents" type="number" min={0} defaultValue={String(editing?.priceCents ?? 0)} /></div>
              <div className="bkn-field"><label htmlFor="bufferBefore">Buffer before (minutes)</label>
                <input id="bufferBefore" name="bufferBefore" type="number" min={0} defaultValue={String(editing?.bufferBefore ?? 0)} /></div>
              <div className="bkn-field"><label htmlFor="bufferAfter">Buffer after (minutes)</label>
                <input id="bufferAfter" name="bufferAfter" type="number" min={0} defaultValue={String(editing?.bufferAfter ?? 0)} /></div>
              <div className="bkn-field"><label htmlFor="minNoticeHours">Minimum notice (hours)</label>
                <input id="minNoticeHours" name="minNoticeHours" type="number" min={0} defaultValue={String(editing?.minNoticeHours ?? 1)} /></div>
              <div className="bkn-field"><label htmlFor="maxAdvanceDays">Maximum advance (days)</label>
                <input id="maxAdvanceDays" name="maxAdvanceDays" type="number" min={1} defaultValue={String(editing?.maxAdvanceDays ?? 60)} /></div>
              <div className="bkn-field"><label htmlFor="siteId">Site</label>
                <select id="siteId" name="siteId" defaultValue={editing?.siteId as string ?? sites[0]?.id}>
                  {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                </select></div>
            </div>
            <fieldset className="bkn-options">
              <legend>Professionals</legend>
              {professionals.map((professional) => <label key={professional.id}>
                <input type="checkbox" name="professionalIds" value={professional.id} defaultChecked={linkedIds.includes(professional.id)} />
                {`${professional.firstName} ${professional.lastName}`.trim()}
              </label>)}
            </fieldset>
            <InlineStack gap="200">
              <Button submit variant="primary" loading={navigation.state !== "idle"}>{editing ? "Save changes" : "Create offering"}</Button>
              {editing ? <Button onClick={() => setEditingId(null)}>Cancel</Button> : null}
            </InlineStack>
          </Form>}
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">All offerings</Text>
          {offerings.length === 0 ? <Text as="p">No offerings yet — create your first one above.</Text> : offerings.map((offering) => (
            <InlineStack key={offering.id as string} align="space-between" blockAlign="center">
              <BlockStack gap="050">
                <Text as="span" fontWeight="semibold">{offering.title as string}</Text>
                <Text as="span" variant="bodySm" tone="subdued">{offering.durationMin as number} min · {offering.capacity as number} capacity</Text>
              </BlockStack>
              <InlineStack gap="200" blockAlign="center">
                <Badge tone={offering.active ? "success" : undefined}>{offering.active ? "Active" : "Archived"}</Badge>
                <Button onClick={() => setEditingId(offering.id as string)}>Edit</Button>
                <Form method="post">
                  <input type="hidden" name="id" value={offering.id as string} />
                  <input type="hidden" name="intent" value={offering.active ? "archive" : "restore"} />
                  <Button submit tone={offering.active ? "critical" : undefined}>{offering.active ? "Archive" : "Restore"}</Button>
                </Form>
              </InlineStack>
            </InlineStack>
          ))}
        </BlockStack>
      </Card>
    </BlockStack>
  </Page>;
}
