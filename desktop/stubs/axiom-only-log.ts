/**
 * Event-name constants used by the shared runtime for its own logging hooks.
 *
 * The desktop build keeps only the names the runtime passes to its logger, so
 * the hosted logging schema and ad-event definitions stay out of the bundle.
 */
export const CONTEXT_PRUNING_COMPLETED_EVENT = 'context_pruning.completed' as const
export const STREAM_RECOVERY_EVENT = 'stream_recovery' as const
export const FILE_WRITE_GUARD_EVENT = 'file_write_guard' as const
export const TOOL_CALL_REPAIR_EVENT = 'tool_call_repair' as const
export const TOOL_CALL_WRITE_EVENT = 'tool_call_write' as const
export const TERMINAL_COMMAND_TIMING_EVENT = 'terminal_command_timing' as const
export const MECHANICAL_COMPACTION_SKIPPED_EVENT = 'mechanical_compaction.skipped' as const
export const CONTEXT_COMPACTION_COMPLETED_EVENT = 'context_compaction_completed' as const
export const TODO_PROGRESS_REMINDER_EVENT = 'todo_progress_reminder' as const
export const FILE_EDIT_LOOP_EVENT = 'file_edit_loop' as const
export const GRAVITY_REPORT_NUDGE_EVENT = 'gravity_report_nudge' as const
export const COMPACTION_FOLLOWUP_EVENT = 'context_compaction.followup' as const
export const COMPACTION_SUMMARY_EVENT = 'compaction_summary' as const
export const COMPACTION_ATTEMPT_EVENT = 'context_compaction.attempt' as const
export const TURN_REVIEW_EVENT = 'turn_review' as const
export const COMPACTION_REQUEST_USAGE_EVENT = 'compaction.request_usage' as const
export const COMPACTION_FIRST_OUTPUT_EVENT = 'context_compaction.first_output' as const
