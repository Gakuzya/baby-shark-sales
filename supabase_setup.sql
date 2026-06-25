-- Create database tables for Baby Shark Sales Tracker
-- Enable Row Level Security (RLS) to ensure data isolation between different users.

-- 1. PRODUCTS TABLE
CREATE TABLE IF NOT EXISTS public.products (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL DEFAULT auth.uid(),
    size TEXT NOT NULL, -- e.g., "Размер 3 (4-9 кг)"
    stock INTEGER DEFAULT 0 CHECK (stock >= 0),
    purchase_price NUMERIC(12, 2) DEFAULT 0.00 CHECK (purchase_price >= 0),
    selling_price NUMERIC(12, 2) DEFAULT 0.00 CHECK (selling_price >= 0),
    notes TEXT,
    "sortOrder" INTEGER DEFAULT 999,
    "defaultPurchasePrice" NUMERIC(12, 2) DEFAULT 0.00 CHECK ("defaultPurchasePrice" >= 0),
    "defaultRetailPrice" NUMERIC(12, 2) DEFAULT 0.00 CHECK ("defaultRetailPrice" >= 0),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS for products
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read/write access for users on their own products" 
ON public.products 
FOR ALL 
TO authenticated 
USING (auth.uid() = user_id OR auth.jwt() ->> 'email' LIKE '%admin%') 
WITH CHECK (auth.uid() = user_id OR auth.jwt() ->> 'email' LIKE '%admin%');


-- 2. CUSTOMERS TABLE (for managing debts and phone numbers)
CREATE TABLE IF NOT EXISTS public.customers (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL DEFAULT auth.uid(),
    name TEXT NOT NULL,
    phone TEXT,
    debt_amount NUMERIC(12, 2) DEFAULT 0.00,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS for customers
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read/write access for users on their own customers" 
ON public.customers 
FOR ALL 
TO authenticated 
USING (auth.uid() = user_id OR auth.jwt() ->> 'email' LIKE '%admin%') 
WITH CHECK (auth.uid() = user_id OR auth.jwt() ->> 'email' LIKE '%admin%');


-- 3. TRANSACTIONS TABLE
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL DEFAULT auth.uid(),
    product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('purchase', 'sale')),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'card', 'debt')),
    customer_name TEXT,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS for transactions
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read/write access for users on their own transactions" 
ON public.transactions 
FOR ALL 
TO authenticated 
USING (auth.uid() = user_id OR auth.jwt() ->> 'email' LIKE '%admin%') 
WITH CHECK (auth.uid() = user_id OR auth.jwt() ->> 'email' LIKE '%admin%');


-- 4. SELLER ACCESS CODES TABLE
CREATE TABLE IF NOT EXISTS public.seller_codes (
    code TEXT PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    duration_days INTEGER DEFAULT 30
);


-- Enable RLS for seller codes
ALTER TABLE public.seller_codes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin full access on seller_codes" 
ON public.seller_codes FOR ALL TO authenticated 
USING (auth.jwt() ->> 'email' LIKE '%admin%')
WITH CHECK (auth.jwt() ->> 'email' LIKE '%admin%');

CREATE POLICY "Users can check codes" 
ON public.seller_codes FOR SELECT TO authenticated 
USING (true);

CREATE POLICY "Users can claim codes" 
ON public.seller_codes FOR UPDATE TO authenticated 
USING (user_id IS NULL)
WITH CHECK (auth.uid() = user_id AND used_at IS NOT NULL);


-- Optional: Create automatic indexes for performance
CREATE INDEX IF NOT EXISTS products_user_id_idx ON public.products(user_id);
CREATE INDEX IF NOT EXISTS transactions_user_id_idx ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS customers_user_id_idx ON public.customers(user_id);
CREATE INDEX IF NOT EXISTS seller_codes_user_id_idx ON public.seller_codes(user_id);


-- 5. USER PROFILES TABLE (for SaaS subscriptions & online state)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    invite_code TEXT,
    subscription_end TIMESTAMP WITH TIME ZONE DEFAULT (timezone('utc'::text, now()) + interval '1 month'),
    last_seen TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    banned_until TIMESTAMP WITH TIME ZONE DEFAULT NULL
);

-- Enable RLS for profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow users to read their own profile"
ON public.profiles FOR SELECT TO authenticated
USING (auth.uid() = id OR auth.jwt() ->> 'email' LIKE '%admin%');

CREATE POLICY "Allow users to update their own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

CREATE POLICY "Allow admin full control on profiles"
ON public.profiles FOR ALL TO authenticated
USING (auth.jwt() ->> 'email' LIKE '%admin%')
WITH CHECK (auth.jwt() ->> 'email' LIKE '%admin%');

-- Create trigger function for automatic profile provisioning on auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, subscription_end)
  VALUES (new.id, new.email, now() + interval '1 month');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create trigger on auth.users
CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Index for profile IDs
CREATE INDEX IF NOT EXISTS profiles_id_idx ON public.profiles(id);

