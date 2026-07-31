import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * Cliente para ler segredos do Supabase Vault.
 * 
 * IMPORTANTE: Este módulo deve ser inicializado ANTES da configuração principal.
 * Ele usa as credenciais do Supabase (URL + anon key) que estão no .env para
 * acessar o Vault e recuperar os segredos sensíveis.
 */

let supabase: SupabaseClient | null = null;

interface VaultSecret {
  id: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

/**
 * Inicializa o cliente Supabase para acessar o Vault.
 * Deve ser chamado antes de qualquer leitura de segredo.
 */
export function initVault(supabaseUrl: string, supabaseKey: string): void {
  supabase = createClient(supabaseUrl, supabaseKey);
}

/**
 * Lê um segredo do Vault pelo nome.
 * 
 * @param secretName - Nome do segredo no Vault
 * @returns O valor do segredo ou null se não encontrado
 */
export async function getSecret(secretName: string): Promise<string | null> {
  if (!supabase) {
    throw new Error('Vault client not initialized. Call initVault() first.');
  }

  try {
    // Usa a função vault.get_secret() do Supabase
    const { data, error } = await supabase
      .rpc('get_secret', { secret_name: secretName });

    if (error) {
      console.error(`Error reading secret "${secretName}" from Vault:`, error.message);
      return null;
    }

    return data || null;
  } catch (err) {
    console.error(`Exception reading secret "${secretName}":`, err);
    return null;
  }
}

/**
 * Lê múltiplos segredos do Vault de uma vez.
 * 
 * @param secretNames - Array com nomes dos segredos
 * @returns Objeto com os segredos lidos (null para os não encontrados)
 */
export async function getSecrets(secretNames: string[]): Promise<Record<string, string | null>> {
  if (!supabase) {
    throw new Error('Vault client not initialized. Call initVault() first.');
  }

  const results: Record<string, string | null> = {};

  // Lê segredos em paralelo
  await Promise.all(
    secretNames.map(async (name) => {
      results[name] = await getSecret(name);
    })
  );

  return results;
}

/**
 * Lista todos os segredos disponíveis no Vault (apenas nomes e descrições).
 * Útil para debug/verificação.
 */
export async function listSecrets(): Promise<VaultSecret[]> {
  if (!supabase) {
    throw new Error('Vault client not initialized. Call initVault() first.');
  }

  try {
    const { data, error } = await supabase
      .from('vault.secrets')
      .select('id, name, description, created_at, updated_at')
      .order('name');

    if (error) {
      console.error('Error listing Vault secrets:', error.message);
      return [];
    }

    return data || [];
  } catch (err) {
    console.error('Exception listing Vault secrets:', err);
    return [];
  }
}

/**
 * Verifica se o Vault está acessível e configurado corretamente.
 */
export async function testVaultConnection(): Promise<boolean> {
  try {
    const secrets = await listSecrets();
    return true;
  } catch {
    return false;
  }
}
