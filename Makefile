.PHONY: demo up down logs test smoke

demo:
	node scripts/generate-sample-images.mjs
	docker compose up --build -d
	node scripts/seed-demo.mjs

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

test:
	npm test
	apps/ml-service/venv/bin/pytest

smoke:
	bash scripts/smoke.sh
