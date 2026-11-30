# Configurazione (una volta sola)

Servono due account gratuiti, senza carta di credito: **Supabase** (dove sta la tua collezione) e **GitHub**
(dove sta il sito e che lo aggiorna ogni sera).

## 1. Supabase — la tua collezione

1. Vai su <https://supabase.com> → **Start your project** → registrati (va bene "Continue with GitHub" dopo il punto 2, oppure email).
2. **New project**: nome `riftbound`, scegli una password per il database (salvala, non servirà spesso),
   regione **Central EU (Frankfurt)**, piano **Free**. Attendi un paio di minuti.
3. Menu a sinistra → **SQL Editor** → **New query** → incolla tutto il contenuto di `supabase/schema.sql` → **Run**.
   Deve comparire "Success. No rows returned".
4. Menu → **Authentication** → **Users** → **Add user** → **Create new user**: la tua email e una password
   (è quella con cui entrerai nell'app), spunta **Auto Confirm User** → **Create user**.
5. Menu → **Authentication** → **Sign In / Providers** (o **Settings**) → disattiva **Allow new users to sign up** → **Save**.
   Così nessun altro può crearsi un account sulla tua app.
6. Menu → **Project Settings** → **API** (o **Data API** / **API Keys**): copia
   - **Project URL** (tipo `https://abcd1234.supabase.co`)
   - la chiave **anon public** (o **publishable**), una stringa lunga.

   Mandale a Claude (oppure incollale tu in `site/config.js`). La chiave *anon* è fatta per stare nel sito:
   i dati restano protetti dal login. **Non** condividere mai la chiave `service_role` / `secret`.

## 2. GitHub — il sito e l'aggiornamento giornaliero

1. Vai su <https://github.com> → **Sign up** → crea l'account.
2. In alto a destra **+** → **New repository**: nome `riftbound-tracker`, **Public**, non aggiungere README → **Create repository**.
3. Manda a Claude l'indirizzo del repository (tipo `https://github.com/tuonome/riftbound-tracker`):
   caricherà lui il progetto. Al primo caricamento Windows ti aprirà una finestra per accedere a GitHub: accedi.
4. Nel repository → **Settings** → **Pages** → **Source**: **GitHub Actions**.
5. **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, due volte:
   - `SUPABASE_URL` = il Project URL del punto 1.6
   - `SUPABASE_ANON_KEY` = la chiave anon del punto 1.6
6. **Actions** → **Aggiorna dati e pubblica** → **Run workflow**. Dopo 2–3 minuti diventa verde.
7. **Settings** → **Pages** mostra l'indirizzo del sito (tipo `https://tuonome.github.io/riftbound-tracker/`).
   Aprilo dal telefono → menu del browser → **Aggiungi a schermata Home**.

Da quel momento i prezzi si aggiornano da soli ogni sera verso le 22:00 (ora italiana).
Se un giorno una fonte non risponde, il sito resta con i prezzi del giorno prima.

## Backup

Nella sezione **Collezione** trovi **Esporta**: ogni tanto scarica il file e conservalo. Con **Importa** lo ripristini
(sostituisce tutto quello che c'è).
