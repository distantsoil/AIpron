FROM python:3.12-slim
RUN pip install --no-cache-dir "mcp>=1.12,<2" uvicorn pypdf google-auth requests
WORKDIR /app
COPY server.py /app/
COPY web /app/web
COPY catalog /app/catalog
USER 1000:1000
EXPOSE 8000
CMD ["python","server.py"]
