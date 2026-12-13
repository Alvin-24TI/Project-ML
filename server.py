# -*- coding: utf-8 -*-
"""
Server lokal ringan untuk Hidden Gem Finder.
- Menyajikan file statis dari folder web/ di http://localhost:8080
- Menyediakan endpoint POST /api/predict untuk fitur 'Cek Game Incaranmu'
  menggunakan model Random Forest terlatih (output/model_bundle.pkl).
"""

import json
import math
import os
import pickle
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")
BUNDLE_PATH = os.path.join(BASE_DIR, "output", "model_bundle.pkl")

with open(BUNDLE_PATH, "rb") as f:
    BUNDLE = pickle.load(f)

RF_MODEL = BUNDLE["rf_model"]
SCALER = BUNDLE["scaler"]
MLB = BUNDLE["mlb"]
SEL_SET = set(BUNDLE["selected_tags"])
NUM_COLS = BUNDLE["num_cols"]
BIN_COLS = BUNDLE["bin_cols"]
PRICE_BINS = BUNDLE["price_bins"]
PRICE_LABELS = BUNDLE["price_labels"]
FEATURE_COLUMNS = BUNDLE["feature_columns"]


def gem_tier(p: float) -> str:
    if p >= 0.72:
        return "Sangat Potensial"
    if p >= 0.60:
        return "Potensial Tinggi"
    if p >= 0.50:
        return "Cukup Menjanjikan"
    return "Perlu Pertimbangan"


def predict_custom_game(payload: dict) -> dict:
    orig_price = max(0.0, float(payload.get("orig_price", 0.0)))
    discount = min(100.0, max(0.0, float(payload.get("discount", 0.0))))
    if payload.get("disc_price") is not None and payload.get("disc_price") != "":
        disc_price = max(0.0, float(payload["disc_price"]))
    else:
        disc_price = round(orig_price * (1.0 - discount / 100.0), 2)

    raw_tags = payload.get("tags", [])
    if isinstance(raw_tags, str):
        raw_tags = [t.strip() for t in raw_tags.split(",") if t.strip()]
    tags = [str(t).strip() for t in raw_tags if str(t).strip()]
    matched_tags = [t for t in tags if t in SEL_SET]

    saving_usd = max(0.0, orig_price - disc_price)
    log_orig = math.log1p(orig_price)
    log_disc = math.log1p(disc_price)
    n_tags = len(tags)
    is_cheap = 1 if disc_price < 5.0 else 0
    deep_discount = 1 if discount >= 75.0 else 0

    df_num = pd.DataFrame(
        [
            {
                "discount": discount,
                "orig_price_usd": orig_price,
                "disc_price_usd": disc_price,
                "log_orig_price": log_orig,
                "log_disc_price": log_disc,
                "saving_usd": saving_usd,
                "n_tags": n_tags,
            }
        ]
    )
    num_scaled = pd.DataFrame(SCALER.transform(df_num[NUM_COLS]), columns=NUM_COLS)

    price_tier = pd.cut([orig_price], bins=PRICE_BINS, labels=PRICE_LABELS, right=False)
    tier_df = (
        pd.get_dummies(price_tier, prefix="tier")
        .astype(int)
        .reindex(columns=["tier_" + l for l in PRICE_LABELS], fill_value=0)
        .reset_index(drop=True)
    )

    bin_df = pd.DataFrame([{"is_cheap": is_cheap, "deep_discount": deep_discount}])

    tag_arr = MLB.transform([matched_tags])
    tag_df = pd.DataFrame(tag_arr, columns=["tag_" + t for t in MLB.classes_])

    X = pd.concat([num_scaled, bin_df, tier_df, tag_df], axis=1)[FEATURE_COLUMNS]
    prob = float(RF_MODEL.predict_proba(X)[0, 1])
    pred_class = 1 if prob >= 0.5 else 0

    return {
        "engine": "Random Forest Classifier (Live Python API)",
        "prob": round(prob, 4),
        "prob_pct": round(prob * 100.0, 1),
        "pred_target": pred_class,
        "pred_label": "Positif Tinggi (≥ 80%)" if pred_class == 1 else "Kurang Positif (< 80%)",
        "tier": gem_tier(prob),
        "orig_price": round(orig_price, 2),
        "disc_price": round(disc_price, 2),
        "discount": int(round(discount)),
        "saving": round(saving_usd, 2),
        "n_tags": n_tags,
        "matched_tags": matched_tags,
        "unmatched_tags": [t for t in tags if t not in SEL_SET],
    }


class HiddenGemHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if self.path == "/api/predict":
            try:
                length = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(length).decode("utf-8")
                payload = json.loads(body) if body else {}
                result = predict_custom_game(payload)
                resp = json.dumps(result, ensure_ascii=False).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(resp)))
                self.end_headers()
                self.wfile.write(resp)
            except Exception as exc:
                err = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(400)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)
            return

        self.send_error(404, "Endpoint not found")


def main():
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("127.0.0.1", port), HiddenGemHandler)
    print(f"Hidden Gem Finder Server aktif di http://localhost:{port}")
    print(f"Endpoint prediksi Random Forest: POST http://localhost:{port}/api/predict")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
