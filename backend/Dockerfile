FROM python:3.11-slim

RUN apt-get update && apt-get install -y \
    libvips-dev libopenslide-dev openslide-tools \
    libspatialite-dev curl build-essential git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt requirements-3d.txt requirements-ai.txt requirements-histoplus.txt ./
RUN pip install --no-cache-dir -r requirements.txt && \
    pip install --no-cache-dir -r requirements-3d.txt && \
    pip install --no-cache-dir -r requirements-ai.txt

# HistoPLUS: CPU torch + timm, then histoplus from git (no xformers), patch ops.py
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir timm==1.0.8 huggingface-hub loguru shapely

# GigaTIME: clone reference code (for architecture + channel order)
RUN git clone --depth 1 https://github.com/prov-gigatime/GigaTIME.git /app/_third_party_gigatime
COPY histoplus/ /app/histoplus_patch/
RUN pip install --no-cache-dir "git+https://github.com/owkin/histoplus.git" --no-deps && \
    pip install --no-cache-dir numpy scikit-image opencv-python-headless pandas tqdm typer
RUN PKG=$(python -c "import histoplus; print(histoplus.__path__[0])") && \
    cp /app/histoplus_patch/helpers/nn/ops.py "$PKG/helpers/nn/ops.py"

COPY . .
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
