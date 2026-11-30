export const meta = () => [{ title: "Booknetic — Merchant Terms & Data Processing Agreement" }];

export default function Terms() {
  return (
    <main id="booknetic-admin" className="bkn-login" style={{ alignItems: "flex-start", padding: "48px 16px" }}>
      <section className="bkn-login-card" style={{ maxWidth: 720, textAlign: "left" }}>
        <p className="bkn-eyebrow">Booknetic</p>
        <h1>Merchant Terms &amp; Data Processing Agreement</h1>
        <p><em>Last updated: 30 November 2026</em></p>

        <p>
          This agreement applies between Booknetic ("we", "us") and a merchant installing
          Booknetic on their Shopify store ("you"). It covers how we process your customers'
          personal data on your behalf while providing the app. For how we handle that data,
          see our <a href="/privacy">Privacy Policy</a>.
        </p>

        <h2>1. What Booknetic does</h2>
        <p>
          Booknetic is a Shopify app that adds appointment-booking functionality to your store.
          To do this, we process personal data of your customers (name, email, phone) that they
          submit when booking an appointment through your storefront.
        </p>

        <h2>2. Roles</h2>
        <p>
          For this data, you are the data controller and Booknetic acts as a data processor,
          processing personal data only as needed to operate the booking functionality you've
          configured, and only on your instructions as expressed through your use of the app.
        </p>

        <h2>3. Our commitments to you</h2>
        <ul>
          <li>We process your customers' data only to provide Booknetic's booking functionality — never for our own marketing or for sale to third parties.</li>
          <li>We limit the data we collect to what's needed: name, email, and phone. We don't collect billing or shipping addresses.</li>
          <li>We automatically process Shopify's standard customer data request, customer redaction, and shop redaction webhooks.</li>
          <li>Every customer record is scoped to your store and is never visible to other merchants using Booknetic.</li>
        </ul>

        <h2>4. Subprocessors</h2>
        <p>We use the following subprocessors strictly to operate Booknetic:</p>
        <ul>
          <li><strong>Resend</strong> — transactional email delivery</li>
          <li><strong>Google</strong> — only if you connect Google Calendar</li>
        </ul>

        <h2>5. Your responsibilities</h2>
        <p>
          You're responsible for having a lawful basis to collect your customers' booking
          information and for your own store's privacy disclosures to your customers.
        </p>

        <h2>6. On uninstall</h2>
        <p>
          When you uninstall Booknetic, we stop processing new data immediately. Per Shopify's
          standard shop redaction process, your store's data is fully deleted from our systems.
        </p>

        <h2>7. Contact</h2>
        <p>
          Questions about this agreement: <a href="mailto:privacy@booknetic.site">privacy@booknetic.site</a>.
        </p>
      </section>
    </main>
  );
}
