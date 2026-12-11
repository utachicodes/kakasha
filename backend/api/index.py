"""Vercel Python serverless entry point for the Kakasha API.

The @vercel/python builder requires the exported ``app`` to be the
FastAPI instance itself, so this module re-exports it unchanged.
Prefix stripping for Vercel rewrites lives in a middleware in
app/main.py. Local development uses uvicorn against app.main:app.
"""
from app.main import app

__all__ = ["app"]
