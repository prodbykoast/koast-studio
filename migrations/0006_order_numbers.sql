-- Direct sales, part 3: short stored order numbers (KST-123).
-- Additive only: one new nullable column and a unique index. No existing row is changed.
-- Docs: docs/direct-sales.md

-- The order number a sale was given when it was created: "KST-" and three digits (100-999). Sales made before
-- this migration keep NULL here and go on showing the number they were issued (K-XXXXXXXX or KS-XXXXXXXX),
-- which is derived from their id. SQLite lets a UNIQUE index hold any number of NULLs, so old rows are fine.
ALTER TABLE sales ADD COLUMN order_no TEXT;

-- The storage-level guarantee: two sales can never hold the same order number, even if two are created at once.
CREATE UNIQUE INDEX IF NOT EXISTS sales_order_no ON sales (order_no);
