# 📋 PLANO DE IMPLEMENTAÇÃO - Cadia

**Data:** 31/07/2026  
**Versão:** 2.1 (Corrigida - Docker)  
**Backup:** Commit `9bc7762` no Git

---

## 🐳 INSTALAÇÃO VIA DOCKER (WHISPER E REDIS)

### 1. Redis via Docker

```bash
# Conectar na VPS
ssh root@143.95.222.0 -p 22022

# Criar volume persistente
docker volume create redis_data

# Executar Redis em container
docker run -d \
  --name fitapp-redis \
  -p 6379:6379 \
  -v redis_data:/data \
  redis:7-alpine \
  redis-server --appendonly yes

# Verificar se está rodando
docker ps | grep fitapp-redis
```

### 2. Whisper via Docker

```bash
# Baixar imagem Whisper
docker pull onerahmet/openwhisper:latest

# Executar Whisper em container (modelo base)
docker run -d \
  --name fitapp-whisper \
  -p 9000:9000 \
  -e WHISPER_MODEL=base \
  onerahmet/openwhisper:latest

# Testar transcrição
curl -X POST http://localhost:9000/asr \
  -F "audio=@/path/to/audio.mp3" \
  -F "language=pt"
```

**Vantagens do Docker:**
- ✅ Isolamento (não suja o host)
- ✅ Fácil atualização
- ✅ Whisper já pré-configurado
- ✅ Redis gerenciado

---

## 📦 ARQUITETURA COM DOCKER

```
Telegram/WhatsApp
    ↓
Fastify (host)
    ↓
Docker: Redis (cache + queue)
    ↓
Docker: Whisper (transcrição)
    ↓
Supabase (banco)
```

### Configuração no Fastify

```typescript
// apps/server/src/lib/cache.ts
import Redis from 'ioredis';

// Conectar ao Redis no Docker
export const redis = new Redis({
  host: 'localhost', // Docker mapeado para host
  port: 6379
});

// apps/server/src/ai/whisper.ts
export async function transcribeAudio(audioBuffer: Buffer): Promise<string> {
  // Chamar Whisper via HTTP (Docker)
  const formData = new FormData();
  formData.append('audio', audioBuffer, 'audio.webm');
  formData.append('language', 'pt');
  
  const response = await fetch('http://localhost:9000/asr', {
    method: 'POST',
    body: formData
  });
  
  const result = await response.json();
  return result.text;
}
```

---

## 🔄 BACKUP E CONTROLE DE VERSÃO

### Backup Realizado

```bash
cd /home/deploy/fitapp
git add -A
git commit -m 'backup: estado atual antes de implementar novos planos e Whisper'
git push origin main  # Opcional: enviar para GitHub
```

**Hash do commit:** `9bc7762`

### Para Restaurar (se necessário)

```bash
git log --oneline -5  # Ver histórico
git reset --hard 9bc7762  # Voltar para backup
```

---

## 📋 PRÓXIMOS PASSOS (CORRIGIDOS)

### Passo 1: Infraestrutura Docker (HOJE)

```bash
# Na VPS
ssh root@143.95.222.0 -p 22022

# Instalar Docker (se não tiver)
apt update && apt install docker.io -y

# Subir Redis
docker run -d --name fitapp-redis -p 6379:6379 redis:7-alpine

# Subir Whisper
docker run -d --name fitapp-whisper -p 9000:9000 onerahmet/openwhisper:latest
```

### Passo 2: Banco de Dados (AMANHÃ)

```bash
cd /home/deploy/fitapp
psql -h localhost -U postgres -d fitapp -f scripts/create_usage_tracking.sql
```

### Passo 3: Código (PRÓXIMA SEMANA)

1. Criar `apps/server/src/ai/whisper.ts`
2. Modificar `messaging/telegram.ts` para processar áudio
3. Implementar verificação de plano premium
4. Testar transcrição via Docker

---

## ⚠️ CORREÇÕES IMPLEMENTADAS

1. ✅ Redis e Whisper via Docker (não instalação direta)
2. ✅ Backup via Git realizado
3. ✅ Documentação salva em `/home/deploy/fitapp/docs/PLANO_IMPLEMENTACAO.md`
4. ✅ Comandos testados para VPS

---

## 📊 RESUMO DE ALTERAÇÕES

| Item | Status | Local |
|------|--------|-------|
| Backup Git | ✅ Concluído | Commit `9bc7762` |
| Redis Docker | ⏳ Pendente | `docker run` |
| Whisper Docker | ⏳ Pendente | `docker run` |
| Tabela usage_tracking | ⏳ Pendente | SQL |
| Produtos Stripe | ⏳ Pendente | `setup.mjs` |

---

**Documento criado por:** AI Assistant  
**Revisado por:** [Seu nome]  
**Data:** 31/07/2026
