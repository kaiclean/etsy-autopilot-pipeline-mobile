CREATE TABLE IF NOT EXISTS product_scans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL REFERENCES shops(id),
 status text NOT NULL CHECK (status IN ('captured','analyzing','needs_information','ready_for_review','draft','failed')),
 model_version text NOT NULL, cache_key text NOT NULL, provider text NOT NULL, model text NOT NULL, notes text NOT NULL, language text NOT NULL,
 analysis jsonb, draft jsonb, metrics jsonb NOT NULL DEFAULT '{}', failure text, ai_cost_chf double precision NOT NULL DEFAULT 0,
 revision integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(shop_id,cache_key)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS scans_history_idx ON product_scans(shop_id,created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS product_scan_images (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scan_id uuid NOT NULL REFERENCES product_scans(id) ON DELETE CASCADE,
 position integer NOT NULL CHECK (position BETWEEN 0 AND 5), fingerprint text NOT NULL, UNIQUE(scan_id,position)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS scan_fingerprint_idx ON product_scan_images(fingerprint);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS private_scan_bytes (
 image_id uuid NOT NULL REFERENCES product_scan_images(id) ON DELETE CASCADE,
 variant text NOT NULL CHECK (variant IN ('original','analysis','thumbnail')), part integer NOT NULL, pixels bytea NOT NULL,
 PRIMARY KEY(image_id,variant,part)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS physical_inventory (
 scan_id uuid PRIMARY KEY REFERENCES product_scans(id) ON DELETE CASCADE,
 quantity integer NOT NULL DEFAULT 1 CHECK(quantity>0), confirmed_attributes jsonb NOT NULL,
 reviewed boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS physical_pricing (
 scan_id uuid PRIMARY KEY REFERENCES product_scans(id) ON DELETE CASCADE, currency text NOT NULL DEFAULT 'CHF',
 inputs jsonb NOT NULL, estimate jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS scanner_requests (
 shop_id uuid NOT NULL REFERENCES shops(id), request_id uuid NOT NULL,
 scan_id uuid NOT NULL REFERENCES product_scans(id) ON DELETE CASCADE, result jsonb,
 PRIMARY KEY(shop_id,request_id)
);
