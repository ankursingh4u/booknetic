import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useFetcher, useLoaderData, useNavigation } from "react-router";
import { Page, Card, BlockStack, InlineStack, Text, Button, Badge, EmptyState, RadioButton, TextField } from "@shopify/polaris";
import { useAppBridge } from "@shopify/app-bridge-react";
import { useEffect, useState } from "react";
import type { loader as themeLinkLoader } from "./app.catalog.theme-link";
import { requireWorkspace } from "../core/auth/admin.server";
import { ensureDefaultSiteAndProfessional } from "../modules/catalog/bootstrap.server";
import { CatalogError, createOffering, listOfferings, setOfferingActive, updateOffering } from "../modules/catalog/offerings.server";
import { createBookingProduct, newOfferingIdentity } from "../modules/catalog/product-setup.server";
import { verifyBookingVariant } from "../modules/catalog/variant.server";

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
  return {
    offerings, sites, professionals, linkedByOffering: Object.fromEntries(linkedByOffering),
    currency: workspace.currency, creationKey: crypto.randomUUID(),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { db, workspace, admin } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "save");
  const id = form.get("id") ? String(form.get("id")) : undefined;
  const creationKey = String(form.get("creationKey") ?? "");
  try {
    if (intent === "archive" || intent === "restore") {
      if (!id) throw new CatalogError("Choose an offering first.");
      await setOfferingActive(db, id, intent === "restore");
      return { ok: true };
    }

    const title = String(form.get("title") ?? "");
    const description = String(form.get("description") ?? "");
    const priceCents = Number(form.get("priceCents") || 0);

    let variantId: string | null = null;
    if (priceCents > 0 && form.has("productMode")) {
      const productMode = String(form.get("productMode") ?? "existing");
      if (productMode === "new") {
        const offeringIdentity = id ?? newOfferingIdentity(workspace.id, creationKey);
        const created = await createBookingProduct(admin, { shopId: workspace.id, serviceId: offeringIdentity, title, description, priceCents });
        variantId = created.variantId;
      } else {
        const suppliedVariantId = String(form.get("variantId") ?? "");
        if (!suppliedVariantId) throw new CatalogError("Choose a Shopify product for this paid offering, or set the price to 0 for a free booking.");
        await verifyBookingVariant(admin, suppliedVariantId, priceCents);
        variantId = suppliedVariantId;
      }
    }

    const input = {
      siteId: String(form.get("siteId") ?? ""),
      title,
      slug: String(form.get("slug") ?? ""),
      description,
      durationMin: Number(form.get("durationMin")),
      bufferBefore: Number(form.get("bufferBefore") || 0),
      bufferAfter: Number(form.get("bufferAfter") || 0),
      capacity: Number(form.get("capacity") || 1),
      priceCents,
      minNoticeHours: Number(form.get("minNoticeHours") || 1),
      maxAdvanceDays: Number(form.get("maxAdvanceDays") || 60),
      professionalIds: form.getAll("professionalIds").map(String),
      variantId,
    };
    const offering = id ? await updateOffering(db, id, input) : await createOffering(db, workspace.id, input);
    return { ok: true, offering, variantId };
  } catch (error) {
    if (error instanceof CatalogError) return { ok: false, error: error.message, creationKey };
    throw error;
  }
}

// Converts a Shopify price string ("699.95") to integer cents, matching how variant.server.ts
// reads a variant's price — so the price we auto-fill always agrees with what save-time
// verification expects, instead of asking the admin to type a matching number themselves.
function centsFromPriceString(price: string): number | null {
  const [whole, fraction = ""] = String(price).split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
  return Number.isSafeInteger(cents) ? cents : null;
}

function ProductSetup({ initialVariantId, priceCents, creationKey, currency, onVariantPriced }: {
  initialVariantId: string; priceCents: number; creationKey: string; currency: string; onVariantPriced: (cents: number) => void;
}) {
  const bridge = useAppBridge();
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [variantId, setVariantId] = useState(initialVariantId);
  const [label, setLabel] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [pickerError, setPickerError] = useState("");
  // Already linked to a product: keep the picker collapsed so editing an unrelated field can't accidentally relink it.
  const [locked, setLocked] = useState(Boolean(initialVariantId));

  async function chooseVariant() {
    setPickerError(""); setChoosing(true);
    try {
      const selection = await bridge.resourcePicker({
        type: "variant", action: "select", multiple: false, filter: { query: "status:active" },
        selectionIds: variantId.startsWith("gid://") ? [{ id: variantId }] : undefined,
      });
      const selected = selection?.[0];
      if (selected) {
        setVariantId(selected.id); setLabel(selected.displayName || selected.product.title || selected.title); setMode("existing");
        const cents = centsFromPriceString(selected.price);
        if (cents !== null) onVariantPriced(cents);
      }
    } catch {
      setPickerError("Shopify's product picker could not open. Retry, or enter a variant ID below.");
    } finally { setChoosing(false); }
  }

  if (priceCents <= 0) return <Text as="p" tone="subdued">Free offering — no Shopify product needed. Set a price above to link one.</Text>;

  return <div className="bkn-field">
    <input type="hidden" name="creationKey" value={creationKey} />
    {locked ? <>
      <input type="hidden" name="productMode" value="existing" /><input type="hidden" name="variantId" value={variantId} />
      <p>✓ Linked to a Shopify product.</p>
      <Button onClick={() => setLocked(false)}>Change linked product</Button>
    </> : <>
      <fieldset className="bkn-options"><legend>Shopify product for paid bookings</legend>
        <RadioButton name="productMode" value="existing" label="Choose an existing product" checked={mode === "existing"} onChange={() => setMode("existing")} />
        <RadioButton name="productMode" value="new" label="Create a new booking product" checked={mode === "new"} onChange={() => setMode("new")} />
      </fieldset>
      {mode === "existing" ? <>
        <input type="hidden" name="variantId" value={variantId} />
        <p>{label || (variantId ? "A Shopify product variant is linked." : "Choose the product variant customers will purchase.")}</p>
        <Button onClick={chooseVariant} loading={choosing} disabled={choosing}>{choosing ? "Opening Shopify…" : variantId ? "Change Shopify product" : "Choose Shopify product"}</Button>
        {pickerError && <p className="bkn-error" role="alert">{pickerError}</p>}
        <small>Price (in {currency}) is filled in from the product you choose.</small>
        <details><summary>Enter a variant ID manually</summary>
          <TextField label="Shopify product variant ID" id="manualVariantId" value={variantId}
            onChange={(value) => { setVariantId(value); setLabel(""); }} placeholder="gid://shopify/ProductVariant/..." autoComplete="off" />
        </details>
      </> : <p>Saving creates one Shopify product at this price and publishes it to your Online Store. Retrying this form reuses the same product.</p>}
    </>}
  </div>;
}

// Keyed by editing?.id in the parent so every field's state (including price, which ProductSetup
// needs as a live value) resets fresh when switching edit targets — a plain useState here would
// otherwise keep whatever value was current when this component first mounted, silently
// resubmitting that stale price on every subsequent save of a different (or no) offering.
function OfferingForm({ editing, sites, professionals, linkedIds, creationKey, currency, onDone }: {
  editing?: Record<string, unknown>; sites: { id: string; name: string }[];
  professionals: { id: string; firstName: string; lastName: string }[]; linkedIds: string[];
  creationKey: string; currency: string; onDone: () => void;
}) {
  const navigation = useNavigation();
  const [priceCents, setPriceCents] = useState(String(editing?.priceCents ?? 0));
  const [offeringKind, setOfferingKind] = useState<"paid" | "free" | null>(
    editing ? (Number(editing.priceCents ?? 0) > 0 ? "paid" : "free") : null,
  );
  const showPriceField = Boolean(editing) || offeringKind === "paid";

  return <Form method="post" className="bkn-form" onSubmit={onDone}>
    <input type="hidden" name="id" value={editing?.id as string ?? ""} />
    {!editing && <fieldset className="bkn-options">
      <legend>What kind of offering is this?</legend>
      <RadioButton name="offeringKindChoice" label="Paid service" checked={offeringKind === "paid"} onChange={() => setOfferingKind("paid")} />
      <RadioButton name="offeringKindChoice" label="Free booking" checked={offeringKind === "free"}
        onChange={() => { setOfferingKind("free"); setPriceCents("0"); }} />
      {offeringKind === null && <span>Choose one to continue.</span>}
    </fieldset>}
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
      {showPriceField ? (
        <div className="bkn-field"><label htmlFor="priceCents">Price (cents)</label>
          <input id="priceCents" name="priceCents" type="number" min={0} value={priceCents} onChange={(event) => setPriceCents(event.target.value)} /></div>
      ) : <input type="hidden" name="priceCents" value="0" />}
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
    {editing ? (
      <ProductSetup initialVariantId={editing?.variantId as string ?? ""} priceCents={Number(priceCents) || 0} creationKey={creationKey} currency={currency}
        onVariantPriced={(cents) => setPriceCents(String(cents))} />
    ) : Number(priceCents) > 0 ? (
      <Text as="p" tone="subdued">Save this offering first, then link a Shopify product here for paid bookings.</Text>
    ) : null}
    <InlineStack gap="200">
      <Button submit variant="primary" loading={navigation.state !== "idle"} disabled={!editing && offeringKind === null}>
        {editing ? "Save changes" : "Create offering"}
      </Button>
      {editing ? <Button onClick={onDone}>Cancel</Button> : null}
    </InlineStack>
  </Form>;
}

export default function Catalog() {
  const { offerings, sites, professionals, linkedByOffering, currency, creationKey: loaderCreationKey } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = offerings.find((o) => o.id === editingId) as Record<string, unknown> | undefined;
  const linkedIds = editing ? linkedByOffering[editing.id as string] ?? [] : [];
  const creationKey = actionData && !actionData.ok ? actionData.creationKey || loaderCreationKey : loaderCreationKey;
  const themeLink = useFetcher<typeof themeLinkLoader>();
  useEffect(() => { if (themeLink.data?.url) window.open(themeLink.data.url, "_top"); }, [themeLink.data]);

  return <Page title="Events/Services">
    <BlockStack gap="400">
      {actionData && !actionData.ok ? <Card><Text as="p" tone="critical">{actionData.error}</Text></Card> : null}

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">{editing ? "Edit offering" : "New offering"}</Text>
          {sites.length === 0 ? <EmptyState heading="No sites yet" image="">
            <p>A default site is created automatically the first time you open this page.</p>
          </EmptyState> : <OfferingForm key={editing?.id as string ?? "new"} editing={editing} sites={sites} professionals={professionals}
            linkedIds={linkedIds} creationKey={creationKey} currency={currency} onDone={() => setEditingId(null)} />}
          {editing?.variantId ? <Button loading={themeLink.state !== "idle"} disabled={themeLink.state !== "idle"}
            onClick={() => themeLink.load("/app/catalog/theme-link?variantId=" + encodeURIComponent(editing.variantId as string))}>
            Add booking widget to theme
          </Button> : null}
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
