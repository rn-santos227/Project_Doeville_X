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

# SDL2-compat loads SDL3.dll dynamically, so it is absent from the PE import table.
foreach(runtime_dll IN LISTS runtime_dlls)
  get_filename_component(dll_name "${runtime_dll}" NAME)
  string(TOLOWER "${dll_name}" dll_name)
  if(dll_name STREQUAL "sdl2.dll")
    get_filename_component(dll_dir "${runtime_dll}" DIRECTORY)
    set(sdl3 "${dll_dir}/SDL3.dll")
    if(EXISTS "${sdl3}")
      file(GET_RUNTIME_DEPENDENCIES
        LIBRARIES "${sdl3}"
        DIRECTORIES ${dll_search_paths}
        PRE_EXCLUDE_REGEXES "^(api|ext)-ms-win-"
        POST_EXCLUDE_REGEXES "[/\\\\]([Ss][Yy][Ss][Tt][Ee][Mm]32|[Ss][Yy][Ss][Ww][Oo][Ww]64)[/\\\\]"
        RESOLVED_DEPENDENCIES_VAR sdl3_dlls
        UNRESOLVED_DEPENDENCIES_VAR missing_sdl3_dlls)
      if(missing_sdl3_dlls)
        message(FATAL_ERROR "Missing SDL3 runtime DLLs: ${missing_sdl3_dlls}")
      endif()
      list(APPEND runtime_dlls "${sdl3}" ${sdl3_dlls})
      list(REMOVE_DUPLICATES runtime_dlls)
    endif()
    break()
  endif()
endforeach()
if(runtime_dlls)
  file(COPY ${runtime_dlls} DESTINATION "${destination}")
endif()
