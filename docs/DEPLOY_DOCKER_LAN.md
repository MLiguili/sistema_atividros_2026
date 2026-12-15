# Guia de Homologação em Rede Local (Docker + Notebook)

Este guia descreve como subir o **Atividros** em um notebook dedicado na rede local (Wi-Fi/cabo) da loja e oficina, permitindo acesso simultâneo pelo balcão (PC) e pela bancada (tablet/celular) via navegador.

## Arquitetura dos Containers

| Serviço | Papel | Consumo típico |
| --- | --- | --- |
| `db` | PostgreSQL 16 (`postgres:16-alpine`) ajustado (`shared_buffers=64MB`, `max_connections=30`) | ~40–80 MB RAM |
| `backend` | FastAPI + Uvicorn (1 worker por padrão) aplicando migrations Alembic no boot | ~90–140 MB RAM |
| `web` | Nginx servindo build estático React/Vite e encaminhando `/api/*` para o backend na mesma origem | ~15–25 MB RAM |

> Como o Nginx atende tanto a interface (`/`) quanto a API (`/api/`) na mesma porta (`8080` por padrão), qualquer celular ou outro computador da rede local acessa pelo IP do notebook sem problemas de CORS.

---

## 1. Pré-requisitos no Notebook

- **Docker** e **Docker Compose v2** (`docker compose version`)
- Portas livres (`8080` por padrão, ajustável via `APP_PORT`)

## 2. Configuração Inicial

Na raiz do projeto (`atividros/`):

1. Copie o arquivo de exemplo de variáveis de ambiente:
   - **Windows (PowerShell):** `Copy-Item .env.example .env`
   - **Linux:** `cp .env.example .env`
2. Edite o `.env` e troque obrigatoriamente:
   - `POSTGRES_PASSWORD`: senha forte do banco
   - `CHAVE_SECRETA`: string aleatória com **32 ou mais caracteres**
   - `ADMIN_INITIAL_PASSWORD`: senha do usuário administrador (`admin`)
   - `SEED_DEMO=false` (mantenha `false` para começar com banco limpo de homologação real, ou `true` caso queira dados de teste)

## 3. Subir o Sistema

```bash
docker compose up -d --build
```

Para acompanhar o primeiro boot (migrations e criação do usuário `admin`):

```bash
docker compose logs -f backend
```

Acesso local no próprio notebook: `http://localhost:8080`

## 4. Acesso por Outros Dispositivos da Rede Local (Balcão / Oficina)

1. Descubra o IP local do notebook:
   - **Windows:** `ipconfig` (procure `Endereço IPv4`, ex.: `192.168.1.50`)
   - **Linux:** `hostname -I`
2. Libere a porta TCP `8080` no firewall do sistema operacional:
   - **Windows (PowerShell como Administrador):**
     ```powershell
     New-NetFirewallRule -DisplayName "Atividros LAN" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow
     ```
   - **Linux (UFW):**
     ```bash
     sudo ufw allow 8080/tcp
     ```
3. Nos tablets/celulares/PCs da mesma rede Wi-Fi/cabo, abra no navegador:
   `http://192.168.1.50:8080` (substituindo pelo IP do notebook).

*(Dica: configure no roteador da loja uma reserva de DHCP para o MAC Address do notebook, evitando que o IP mude após quedas de energia.)*

## 5. Operação Diária, Backup e Atualização

- **Parar sem perder dados:** `docker compose down` *(os dados permanecem nos volumes `atividros_pgdata` e `atividros_uploads`)*
- **Subir novamente:** `docker compose up -d`
- **Backup manual do PostgreSQL:**
  ```bash
  docker compose exec -T db pg_dump -U atividros atividros > backup_atividros.sql
  ```
- **Restaurar backup do PostgreSQL:**
  ```bash
  Get-Content backup_atividros.sql | docker compose exec -T db psql -U atividros -d atividros
  ```
- **Backup dos anexos (`atividros_uploads`):**
  ```bash
  docker run --rm -v atividros_uploads:/dados:ro -v "${PWD}:/backup" alpine tar czf /backup/backup_uploads.tar.gz -C /dados .
  ```
- **Restaurar anexos (`atividros_uploads`):**
  ```bash
  docker run --rm -v atividros_uploads:/dados -v "${PWD}:/backup" alpine sh -c "rm -rf /dados/* && tar xzf /backup/backup_uploads.tar.gz -C /dados"
  ```
- **Atualizar após `git pull`:**
  ```bash
  docker compose up -d --build
  ```
