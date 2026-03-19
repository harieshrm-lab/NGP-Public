# NGP — Nex Gen Pathology Platform

Open-source digital pathology platform: whole slide imaging, AI cell analysis (HistoPLUS, GigaTIME), and annotations.

## Quick Start

```bash
# 1. Create .env from example (required for model weights)
cp .env.example .env
# Edit .env: set HUGGING_FACE_HUB_TOKEN (get one at https://huggingface.co/settings/tokens)

# 2. Start backend and frontend
docker-compose up --build

# Open http://localhost:3000
```

## Local Development (without Docker)

```bash
# Terminal 1: Backend
cd backend && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Terminal 2: Frontend (with proxy to localhost backend)
cd frontend && VITE_PROXY_TARGET=http://localhost:8000 npm run dev

# Open http://localhost:3000
```

## Sample Slide

A sample .jp2 file is at `samples/samplewsi.jp2`. Use it to test the upload flow:

1. Go to http://localhost:3000/upload
2. Drag and drop the sample file
3. Fill in: Case ID, Block ID, Slide ID, Test Name, Stain, Organ System
4. Click Upload

## API

- Swagger docs: http://localhost:8000/docs
- Health: http://localhost:8000/health

## Push Protocol (Never Miss a Push)

To automatically push to GitHub every day you make progress:

```bash
./scripts/setup-daily-push.sh   # One-time setup
```

Runs at 6 PM and 11 PM daily. Or run manually: `./scripts/daily-push.sh`

See [docs/PUSH_PROTOCOL.md](docs/PUSH_PROTOCOL.md) for details.
