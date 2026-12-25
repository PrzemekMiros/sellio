SELLNEXO / SUBIEKT GT - CENTRAL STOCK SYNC
Target: InsERT GT 1.89 SP1 HF1. Verify on a local copy first.

REQUIREMENTS
- Windows PowerShell 5.1 on a workstation with access to the Subiekt SQL server.
- Read-only Windows SQL access to dbo.tw__Towar, dbo.tw_Cena, dbo.tw_Stan and dbo.sl_Magazyn.
- Licensed and locally registered Sfera for Subiekt GT.
- A SQL login and Subiekt operator accepted by Sfera. The script stores both passwords
  as DPAPI-protected SecureString values; they are usable only by the same Windows
  user on the same computer. The SQL login is used only to start Sfera. The script
  never issues SQL writes.

SETUP
1. Deploy both migrations:
   supabase/migrations/20261211180000_subiekt_provider.sql
   supabase/migrations/20261225220000_subiekt_inventory_sync.sql
   Then deploy the matching SellNexo backend and frontend.
2. In SellNexo Integrations, create a Subiekt GT connection and save the one-time
   integration ID and token.
3. Extract this ZIP to a private folder on the Windows connector workstation. Run:
   powershell.exe -NoProfile -File .\Sync-Subiekt.ps1 -Configure
   Enter the SQL server, database, physical Subiekt warehouse ID, gross PLN price
   level (1-10), SellNexo ID and token. Leave the token field empty to retain the
   existing protected token when migrating an older config.
4. Keep the local WriteBack gate disabled for the first import. Run a normal sync
   once to seed SellNexo central on_hand from Subiekt; this imports catalog data but
   creates no PW/RW documents while the server gate is disabled.
5. Review the central stock table in SellNexo and adjust on_hand if needed. Run a
   read-only preview:
   powershell.exe -NoProfile -File .\Sync-Subiekt.ps1 -Preview
   The preview sends read-only stock snapshots to SellNexo and displays initial
   central-stock seeds, inbound changes, proposed PW/RW targets and conflicts. It
   creates no Subiekt documents and does not change central inventory. If both
   PW/RW gates are enabled, it also verifies that Sfera can open the selected base.
6. To permit writeback, enable PW/RW in the SellNexo integration details. Rerun
   -Configure and explicitly type YES for the local gate. Run -Preview again; only
   after reviewing the exact PW/RW targets type APPLY. The first normal sync creates
   the reviewed documents and verifies stock by rereading SQL. Automatic PW/RW runs
   remain disabled locally until that first document is verified.
7. Task Scheduler: use the same Windows account and private config path; run every
   five minutes and prevent a second instance while the first is still running.

SYNC RULES
- The central inventory model stores whole-unit on_hand, reserved, safety_stock and
  available. Subiekt is synchronized with physical on_hand; reservations and the
  safety threshold are not written as physical quantity. Order imports do not yet
  create central reservations through this connector.
- Each Subiekt product must have a non-empty symbol; Sfera uses the symbol to load
  the product position for a PW/RW document.
- First sync seeds central on_hand from Subiekt when no prior SellNexo stock exists.
- If only Subiekt changed, SellNexo central on_hand is updated. If only SellNexo
  changed, the connector targets the central quantity through PW (increase) or RW
  (decrease), then rereads Subiekt to verify it.
- If both sides changed to different quantities, neither side is overwritten.
  Resolve the conflict in the SellNexo integration details.
- PW/RW affect Subiekt's inventory valuation according to its configured rules.
  Verify the first documents with the Subiekt administrator/accountant.
- Stock quantities must be whole units. Fractional stock is rejected, not rounded.
- The connector never writes to Subiekt SQL tables. It reads stock, and all writeback
  is through Sfera documents. If a write result is uncertain, the next run rereads
  physical stock and compares the absolute target before creating another document.

SCOPE
The connector imports product type 1, symbol, name, gross PLN price, blocked status
and physical stock for one Subiekt warehouse. Each company/warehouse needs a separate
integration. Services, kits, images and documents are not imported. Deleted products
are not automatically removed; block them in Subiekt and run a full sync first.

The Subiekt GT/Sfera COM calls are version-sensitive. Public examples verify the
PW/RW method names but are not an InsERT API specification. The first -Preview and
first enabled PW/RW run must be checked on a licensed local Subiekt GT installation.
