-- Supabase schema patch for Exam System tables
-- Run this in Supabase SQL Editor to enable Exams, Questions, Submissions, and Leaderboard.

create table if not exists exams (
    id uuid primary key default gen_random_uuid(),
    subject_id uuid references subjects(id) on delete cascade,
    teacher_id uuid references teachers(id) on delete set null,
    title text not null,
    description text default '',
    exam_type text not null check (exam_type in ('mcq', 'written')),
    duration_mins integer default 60,
    total_marks integer default 100,
    status text not null default 'active' check (status in ('active', 'closed')),
    closes_at timestamp with time zone,
    created_at timestamp with time zone default now()
);

create table if not exists mcq_questions (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exams(id) on delete cascade,
    question_text text not null,
    option_a text not null,
    option_b text not null,
    option_c text not null,
    option_d text not null,
    correct_option text not null check (correct_option in ('A', 'B', 'C', 'D')),
    marks integer not null default 1,
    created_at timestamp with time zone default now()
);

create table if not exists written_questions (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exams(id) on delete cascade,
    question_text text not null,
    max_marks integer not null default 10,
    created_at timestamp with time zone default now()
);

create table if not exists exam_submissions (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exams(id) on delete cascade,
    student_id uuid not null references students(id) on delete cascade,
    student_name text,
    score numeric default 0,
    total_marks integer default 0,
    status text default 'submitted' check (status in ('submitted', 'graded', 'pending')),
    submitted_at timestamp with time zone default now(),
    created_at timestamp with time zone default now()
);

create table if not exists mcq_answers (
    id uuid primary key default gen_random_uuid(),
    submission_id uuid not null references exam_submissions(id) on delete cascade,
    question_id uuid not null references mcq_questions(id) on delete cascade,
    selected_option text,
    is_correct boolean default false,
    marks_awarded numeric default 0,
    created_at timestamp with time zone default now()
);

create table if not exists written_answers (
    id uuid primary key default gen_random_uuid(),
    submission_id uuid not null references exam_submissions(id) on delete cascade,
    question_id uuid not null references written_questions(id) on delete cascade,
    answer_text text default '',
    marks_awarded numeric default 0,
    feedback text default '',
    created_at timestamp with time zone default now()
);

create table if not exists leaderboard (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exams(id) on delete cascade,
    student_id uuid not null references students(id) on delete cascade,
    student_name text not null,
    score numeric not null default 0,
    total_marks integer not null default 0,
    rank integer default 0,
    updated_at timestamp with time zone default now(),
    unique(exam_id, student_id)
);

create index if not exists idx_exams_subject_id on exams(subject_id);
create index if not exists idx_exams_teacher_id on exams(teacher_id);
create index if not exists idx_mcq_questions_exam_id on mcq_questions(exam_id);
create index if not exists idx_written_questions_exam_id on written_questions(exam_id);
create index if not exists idx_exam_submissions_exam_id on exam_submissions(exam_id);
create index if not exists idx_exam_submissions_student_id on exam_submissions(student_id);
create index if not exists idx_leaderboard_exam_id on leaderboard(exam_id);
create index if not exists idx_leaderboard_score on leaderboard(score desc);

-- Reload PostgREST schema cache
select pg_notify('pgrst', 'reload schema');
