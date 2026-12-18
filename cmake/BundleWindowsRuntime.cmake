cmake_minimum_required(VERSION 3.20)

set(CMAKE_GET_RUNTIME_DEPENDENCIES_PLATFORM windows+pe)
find_program(CMAKE_GET_RUNTIME_DEPENDENCIES_COMMAND NAMES objdump REQUIRED)
set(CMAKE_GET_RUNTIME_DEPENDENCIES_TOOL objdump)
file(TO_CMAKE_PATH "$ENV{PATH}" dll_search_paths)

file(GET_RUNTIME_DEPENDENCIES
  EXECUTABLES "${engine}"
  DIRECTORIES ${dll_search_paths}
  PRE_EXCLUDE_REGEXES "^(api|ext)-ms-win-"
  POST_EXCLUDE_REGEXES "[/\\\\]([Ss][Yy][Ss][Tt][Ee][Mm]32|[Ss][Yy][Ss][Ww][Oo][Ww]64)[/\\\\]"
  RESOLVED_DEPENDENCIES_VAR runtime_dlls
  UNRESOLVED_DEPENDENCIES_VAR missing_dlls)

if(missing_dlls)
  list(JOIN missing_dlls ", " missing_list)
  message(FATAL_ERROR "Missing runtime DLLs: ${missing_list}. Use the engine toolchain on PATH.")
endif()
if(runtime_dlls)
  file(COPY ${runtime_dlls} DESTINATION "${destination}")
endif()
