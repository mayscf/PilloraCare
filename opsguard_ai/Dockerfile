FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY config.py models.py tools.py memory.py agents.py app.py eval_runner.py ./
COPY static ./static

ENV HOST=0.0.0.0
ENV PORT=8000
ENV OPSGUARD_DB_PATH=/tmp/opsguard_state.db

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
