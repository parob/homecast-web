import MarketingHeader from '@/components/marketing/MarketingHeader';
import MarketingFooter from '@/components/marketing/MarketingFooter';

const Privacy = () => {
  return (
    <div className="min-h-screen bg-background">
      <MarketingHeader />

      <main className="pt-16">
        <section className="w-full py-16 px-6">
          <div className="mx-auto max-w-3xl">
            <h1 className="text-4xl font-bold mb-2">Privacy Policy</h1>
            <p className="text-muted-foreground mb-12">Last updated: December 2026</p>

            <div className="space-y-8">
              <div>
                <h2 className="text-xl font-semibold mb-3">1. Introduction</h2>
                <p className="text-muted-foreground leading-relaxed">
                  Parob Ltd ("we", "us", "our") operates Homecast. This Privacy Policy explains how we
                  collect, use, and protect your information when you use our Service.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">2. Information We Collect</h2>

                <h3 className="text-base font-medium mt-4 mb-2">Account Information</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">When you create an account, we collect:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>Email address</li>
                  <li>Password (securely hashed)</li>
                  <li>Name (optional)</li>
                </ul>

                <h3 className="text-base font-medium mt-4 mb-2">Payment Information</h3>
                <p className="text-muted-foreground leading-relaxed">
                  For paid subscriptions, payment is processed by our payment provider. We do not store
                  your full card details—only a token for recurring billing.
                </p>

                <h3 className="text-base font-medium mt-4 mb-2">HomeKit Data</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  We store the names of your homes, rooms, accessories and scenes, so that your dashboard,
                  sharing and automations work. Commands and accessory readings pass through our servers.
                  We do not keep a history of them unless you turn on Analytics (below), except for:
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>
                    <strong className="text-foreground">Connection checks:</strong> to check that a home is
                    still answering, we read an accessory from time to time. We keep its name, the value it
                    gave and whether it answered, normally for about 7 days.
                  </li>
                  <li>
                    <strong className="text-foreground">Webhooks:</strong> if you set one up, we keep a copy
                    of each delivery, including the accessory change it reports, for about 7 days.
                  </li>
                  <li>
                    <strong className="text-foreground">Cameras:</strong> a relay we run for you keeps the
                    last picture from each camera. We do not make recordings.
                  </li>
                  <li>
                    <strong className="text-foreground">Agent and server logs:</strong> described below.
                  </li>
                </ul>

                <h3 className="text-base font-medium mt-4 mb-2">Agent</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  When you use Agent, or an automation that has an Agent step, we send OpenAI what you
                  wrote and what is needed to answer it. That can include the names of your homes, rooms,
                  accessories and scenes, and their current state. OpenAI's models write the answers, and
                  OpenAI stores the conversation so that it can be continued.
                </p>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  We keep a conversation until you delete it or it has not been used for 30 days, and
                  anything you ask Agent to remember until you remove it. If you set a home's location for
                  weather, we store it to within about a kilometre and send that to MET Norway to get the
                  forecast. The Community Edition does not include Agent.
                </p>

                <h3 className="text-base font-medium mt-4 mb-2">Analytics (opt-in)</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  Analytics is off by default. If you turn it on for a home (Settings → Homes → the home), we record
                  how the characteristics you choose change over time — for example temperature readings
                  or when a light switched on — so we can show you charts. Recorded samples are kept
                  indefinitely, alongside hourly and daily summaries that keep long-range charts fast.
                  You can export your recorded data or delete all of it at any time from the same
                  settings screen; deleting your account deletes it too. In the Community Edition,
                  recorded data never reaches our servers at all — it is stored only on your own Mac.
                </p>

                <h3 className="text-base font-medium mt-4 mb-2">Device Product Information</h3>
                <p className="text-muted-foreground leading-relaxed">
                  When the Smart Deals feature is enabled, we collect and store the manufacturer name and
                  model identifier of your HomeKit accessories (for example, "Signify" and "LCA001"). This
                  information is stored in aggregate form and is not linked to your account. We use it to
                  identify relevant deals on accessories compatible with your home. We do not store the
                  names you have given to your accessories.
                </p>

                <h3 className="text-base font-medium mt-4 mb-2">Usage Data</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">We collect usage data to improve the Service. In the cloud service, some of it is linked to your account:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>Feature usage patterns</li>
                  <li>Error reports and crash logs</li>
                  <li>Performance metrics</li>
                </ul>

                <h3 className="text-base font-medium mt-4 mb-2">Google Services</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  Our website, apps and the Community Edition load Google Analytics and Google Fonts
                  from Google, which receives your IP address and browser details when they load. Google's
                  advertising script is loaded only on the website, on pages that show an advert. There, analytics and advertising cookies are used only if
                  you accept them. Our apps and the Community Edition do not ask, and have them turned on.
                </p>

                <h3 className="text-base font-medium mt-4 mb-2">Community Edition Usage Statistics</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">
                  The Community Edition runs entirely on your own Mac and has no account. So that we know
                  how it is being used and which app versions are still in the field, a Community relay
                  sends us, separately from the Google services above, one anonymous report every 24 hours. It contains <strong className="text-foreground">counts only</strong>:
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>A random identifier generated on your Mac, not linked to you or any account</li>
                  <li>App version, build, platform, OS version and locale</li>
                  <li>How many homes, rooms, accessories, scenes, automations and users the relay serves</li>
                  <li>How many accessories of each broad type (lights, switches, sensors, and so on)</li>
                  <li>Which features are switched on (login required, MQTT, History, automations)</li>
                  <li>How many client devices connected, and of what kind (browser, iOS, Home Assistant…)</li>
                  <li>How many requests, device changes, scene runs and automation runs occurred</li>
                </ul>
                <p className="text-muted-foreground leading-relaxed mt-2">
                  It never contains the names of your homes, rooms, accessories or scenes, any accessory
                  identifier, any sensor reading or accessory state, the contents of your automations,
                  your IP address, your hostname, or anything about the people who use the relay. The
                  counts above are counts of your accessories, not data about them — nothing in this
                  report describes what any accessory is or what it did. Reports are kept for 400 days.
                  The reporting code is open source and can be read in full in the Homecast repository.
                </p>

                <h3 className="text-base font-medium mt-4 mb-2">Log Data</h3>
                <p className="text-muted-foreground leading-relaxed mb-2">Our servers automatically collect:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>IP address</li>
                  <li>Browser type and version</li>
                  <li>Access times</li>
                  <li>Referring pages</li>
                  <li>Your account identifier, and your email address for events such as signing in</li>
                  <li>The requests your apps make, which can identify the accessory they are about</li>
                </ul>
                <p className="text-muted-foreground leading-relaxed mt-2">Server logs are kept for 30 days.</p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">3. How We Use Your Information</h2>
                <p className="text-muted-foreground leading-relaxed mb-2">We use your information to:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>Provide and maintain the Service</li>
                  <li>Process your subscription and payments</li>
                  <li>Identify relevant deals on accessories compatible with your home</li>
                  <li>Send important service updates</li>
                  <li>Respond to support requests</li>
                  <li>Improve the Service</li>
                  <li>Detect and prevent fraud or abuse</li>
                </ul>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">4. Sharing Your Information</h2>
                <p className="text-muted-foreground leading-relaxed mb-2">We do not sell your personal information. We may share information with:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li><strong className="text-foreground">Service providers:</strong> Payment processors, hosting providers, analytics services, OpenAI (for Agent), MET Norway (for weather), and advertising measurement (OpenAI is told that an advert led to an account, only if you accept cookies on the website, and never who you are)</li>
                  <li><strong className="text-foreground">Deal partners:</strong> When you click a deal link, you are directed to the retailer's website (e.g., Amazon). The retailer may receive standard browser information (IP address, cookies) as part of the page visit. We do not send your personal information to deal partners. As an Amazon Associate, Homecast earns from qualifying purchases.</li>
                  <li><strong className="text-foreground">Legal requirements:</strong> When required by law or to protect our rights</li>
                  <li><strong className="text-foreground">Business transfers:</strong> In connection with a merger or acquisition</li>
                </ul>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">5. Smart Deals</h2>
                <p className="text-muted-foreground leading-relaxed mb-3">
                  The free tier includes Smart Deals — a feature that identifies price drops and deals on
                  smart home accessories compatible with yours. This feature uses the manufacturer
                  and model information from your HomeKit accessories (in aggregate, not linked to your
                  account) to match relevant products.
                </p>
                <p className="text-muted-foreground leading-relaxed mb-3">
                  We process this information based on our legitimate interest in providing useful features
                  to our users (GDPR Article 6(1)(f)). No personal data is shared with retailers or
                  deal networks. Paid subscribers can disable Smart Deals in their account settings.
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  When you click a deal link, you will be directed to the retailer's website. Homecast may
                  earn a commission from qualifying purchases through deal programmes.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">6. Home Sharing</h2>
                <p className="text-muted-foreground leading-relaxed">
                  When you share access to your home via Homecast, the recipient can see the accessories and
                  rooms you've shared. Share links may include passcodes you set. You control what is
                  shared and can revoke access at any time.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">7. Data Security</h2>
                <p className="text-muted-foreground leading-relaxed mb-2">We protect your data using:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>TLS 1.3 encryption for all connections</li>
                  <li>Secure password hashing (PBKDF2)</li>
                  <li>Token-based authentication with configurable expiration</li>
                  <li>Regular security audits</li>
                </ul>
                <p className="text-muted-foreground leading-relaxed mt-3">
                  However, no method of transmission over the Internet is 100% secure. We cannot guarantee
                  absolute security.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">8. Data Retention</h2>
                <p className="text-muted-foreground leading-relaxed">
                  We retain your account information while your account is active. If you delete your account,
                  we will delete your personal data within 30 days, except where we are required to retain it
                  for legal purposes.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">9. Your Rights</h2>
                <p className="text-muted-foreground leading-relaxed mb-2">Depending on your location, you may have the right to:</p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                  <li>Access your personal data</li>
                  <li>Correct inaccurate data</li>
                  <li>Delete your data</li>
                  <li>Export your data</li>
                  <li>Object to processing</li>
                  <li>Withdraw consent</li>
                  <li>Disable Smart Deals in your account settings (available to paid subscribers)</li>
                </ul>
                <p className="text-muted-foreground leading-relaxed mt-3">
                  To exercise these rights, contact us at privacy@parob.com.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">10. International Transfers</h2>
                <p className="text-muted-foreground leading-relaxed">
                  Your data may be processed in countries outside your own. We ensure appropriate safeguards
                  are in place for international transfers.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">11. Children's Privacy</h2>
                <p className="text-muted-foreground leading-relaxed">
                  The Service is not intended for children under 16. We do not knowingly collect information
                  from children under 16.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">12. Changes to This Policy</h2>
                <p className="text-muted-foreground leading-relaxed">
                  We may update this Privacy Policy from time to time. We will notify you of material changes
                  via email or through the Service.
                </p>
              </div>

              <div>
                <h2 className="text-xl font-semibold mb-3">13. Contact Us</h2>
                <p className="text-muted-foreground leading-relaxed">
                  For privacy-related questions, contact us at:<br />
                  Parob Ltd<br />
                  Email: privacy@parob.com
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
};

export default Privacy;
