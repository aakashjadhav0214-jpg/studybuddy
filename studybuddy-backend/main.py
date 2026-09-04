"""StudyBuddy FastAPI REST API"""
from fastapi import FastAPI, Request, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from routes import student, upload, chat, notes, voice, memory, study_data, emotion, org, exam

app = FastAPI(title="StudyBuddy API")


@app.on_event("startup")
def startup():
    print("StudyBuddy REST API is running")
    print("All routes loaded")


from starlette.exceptions import HTTPException as StarletteHTTPException


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "status": "error"},
        headers=exc.headers,
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    if isinstance(exc, (HTTPException, StarletteHTTPException)):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail, "status": "error"},
            headers=getattr(exc, "headers", None),
        )

    msg = str(exc)
    lowered = msg.lower()
    if "pgrst205" in lowered or "could not find the table" in lowered:
        if any(term in lowered for term in ["exam", "mcq", "written", "leaderboard"]):
            detail = (
                "Exam storage tables are not set up yet in Supabase. "
                "Please run studybuddy-backend/supabase_patch_exam_tables.sql in Supabase SQL Editor once, then retry."
            )
        else:
            detail = (
                "Database table is not set up yet in Supabase. "
                "Please run studybuddy-backend/supabase_schema.sql in Supabase SQL Editor once, then retry."
            )
        return JSONResponse(
            status_code=503,
            content={"detail": detail, "error": msg, "status": "error"},
        )

    return JSONResponse(
        status_code=500,
        content={"detail": str(exc), "error": str(exc), "status": "error"},
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(student.router, prefix="/api", tags=["student"])
app.include_router(upload.router, prefix="/api", tags=["upload"])
app.include_router(chat.router, prefix="/api", tags=["chat"])
app.include_router(notes.router, prefix="/api", tags=["notes"])
app.include_router(voice.router, prefix="/api", tags=["voice"])
app.include_router(memory.router, prefix="/api", tags=["memory"])
app.include_router(study_data.router, prefix="/api", tags=["study-data"])
app.include_router(emotion.router, prefix="/api", tags=["emotion"])
app.include_router(org.router, prefix="/api", tags=["org"])
app.include_router(exam.router, prefix="/api", tags=["exam"])


@app.get("/")
def root():
    return {"status": "ok", "message": "StudyBuddy API Running"}
