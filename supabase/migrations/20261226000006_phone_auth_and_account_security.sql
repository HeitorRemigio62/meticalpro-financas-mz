-- ============================================================================
-- MIGRATION 006: Autenticação por Telemóvel Moçambicano (+258), Unicidade,
--                Estado de Verificação e Gestão Segura de Contas
-- ============================================================================

-- 1. Coluna de verificação SMS no perfil
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Normalizar eventuais números existentes que não cumpram o formato padrão antes da constraint
UPDATE public.profiles
SET phone = ''
WHERE phone IS NOT NULL
  AND phone <> ''
  AND phone !~ '^\+2588[2-7][0-9]{7}$';

-- 2. Restrição de formato exclusivo +258 (quando preenchido) e unicidade sem duplicação
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS chk_profiles_mz_phone;
ALTER TABLE public.profiles
  ADD CONSTRAINT chk_profiles_mz_phone
  CHECK (phone IS NULL OR phone = '' OR phone ~ '^\+2588[2-7][0-9]{7}$');

DROP INDEX IF EXISTS uq_profiles_phone_normalized;
CREATE UNIQUE INDEX uq_profiles_phone_normalized
  ON public.profiles (phone)
  WHERE phone IS NOT NULL AND phone <> '';

-- 3. Actualizar seed_user_defaults e handle_new_user para preservar telefone (+258) na mesma conta
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_phone TEXT;
  v_clean_phone TEXT := '';
  v_phone_verified BOOLEAN := (NEW.phone_confirmed_at IS NOT NULL);
BEGIN
  v_raw_phone := COALESCE(
    NULLIF(TRIM(NEW.phone), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), ''),
    ''
  );

  IF v_raw_phone <> '' AND v_raw_phone ~ '^\+2588[2-7][0-9]{7}$' THEN
    v_clean_phone := v_raw_phone;
  END IF;

  PERFORM public.seed_user_defaults(
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
  );

  IF v_clean_phone <> '' THEN
    UPDATE public.profiles
    SET
      phone = v_clean_phone,
      phone_verified = v_phone_verified
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

-- Sincronizar confirmação de telefone caso auth.users seja confirmado via SMS OTP
CREATE OR REPLACE FUNCTION public.sync_auth_phone_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT;
BEGIN
  v_phone := COALESCE(NULLIF(TRIM(NEW.phone), ''), '');
  IF v_phone <> '' AND v_phone ~ '^\+2588[2-7][0-9]{7}$' THEN
    UPDATE public.profiles
    SET
      phone = v_phone,
      phone_verified = (NEW.phone_confirmed_at IS NOT NULL)
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_phone_updated ON auth.users;
CREATE TRIGGER on_auth_user_phone_updated
  AFTER UPDATE OF phone, phone_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_auth_phone_to_profile();

-- 4. RPC pública segura (booleana) para impedir duplicação de números +258 sem expor dados de contas
CREATE OR REPLACE FUNCTION public.is_mz_phone_available(
  p_phone TEXT,
  p_exclude_user_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT := TRIM(COALESCE(p_phone, ''));
BEGIN
  IF v_phone = '' OR v_phone !~ '^\+2588[2-7][0-9]{7}$' THEN
    RETURN FALSE;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE phone = v_phone
      AND (p_exclude_user_id IS NULL OR id <> p_exclude_user_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_mz_phone_available(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_mz_phone_available(TEXT, UUID) TO anon, authenticated;
