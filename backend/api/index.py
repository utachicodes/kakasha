"""Vercel Python serverless entry point for the Kakasha API.

Vercel serves this ASGI app for every route (see vercel.json rewrites).
Local development uses uvicorn against app.main:app instead.
"""
from app.main import app

__all__ = ["app"]
