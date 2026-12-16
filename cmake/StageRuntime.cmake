file(MAKE_DIRECTORY "${destination}/cache")
configure_file("${source}/config.ini" "${destination}/config.ini" COPYONLY)
file(COPY "${source}/resources" "${source}/scripts" DESTINATION "${destination}"
  PATTERN "logs" EXCLUDE)
