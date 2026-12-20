"""Read and write the engine's version 1 data-only scene format."""

import math
import re
import struct


MAX_SCENE_BYTES = 16 * 1024 * 1024
ENTITY_ID = re.compile(r"[A-Za-z0-9_.-]{1,128}")
SCENE_NAME = re.compile(r"[A-Za-z0-9_-]{1,64}")
TOKEN = re.compile(r'\s*(?:"((?:[^"\\]|\\[\s\S])*)"|([^\s"]+))')


class SceneReader:
  def __init__(self, source):
    if len(source) > MAX_SCENE_BYTES:
      raise ValueError("Scene exceeds 16 MiB")
    self.source = source.decode("utf-8")
    self.offset = 0

  def token(self, quoted=False):
    match = TOKEN.match(self.source, self.offset)
    if not match or (match[1] is not None) != quoted:
      raise ValueError("Expected a quoted scene value" if quoted else "Expected a scene token")
    self.offset = match.end()
    value = re.sub(r"\\([\s\S])", r"\1", match[1]) if quoted else match[2]
    if "\0" in value:
      raise ValueError("Invalid null character in scene")
    return value

  def expect(self, expected):
    if self.token() != expected:
      raise ValueError(f"Expected {expected} in scene")


def scene_number(value):
  if type(value) not in (float, int):
    raise ValueError("Scene numbers must be finite")
  try:
    if not math.isfinite(value):
      raise ValueError("Scene numbers must be finite")
    struct.pack("f", value)
  except (OverflowError, struct.error) as error:
    raise ValueError("Scene number exceeds the engine's float range") from error
  return value


def read_scene(source):
  reader = SceneReader(source)
  reader.expect("DOEVILLE_SCENE")
  reader.expect("1")
  reader.expect("state")
  state = reader.token(quoted=True)
  if not state:
    raise ValueError("Scene state name is empty")
  entities = {}
  order = reader.token()
  while order == "entity":
    entity_id = reader.token(quoted=True)
    template = reader.token(quoted=True)
    layer = reader.token(quoted=True)
    coordinates = {axis: scene_number(float(reader.token())) for axis in "xyz"}
    active = reader.token()
    if not ENTITY_ID.fullmatch(entity_id) or not template or active not in ("0", "1"):
      raise ValueError(f"Invalid scene entity {entity_id!r}")
    if entity_id in entities:
      raise ValueError(f"Duplicate scene entity ID {entity_id!r}")
    numeric = {}
    order = reader.token()
    while order == "numeric":
      component = reader.token(quoted=True)
      if not component or component in numeric:
        raise ValueError(f"Invalid or duplicate component on {entity_id!r}")
      values = {}
      order = reader.token()
      while order == "value":
        name = reader.token(quoted=True)
        if not name or name in values:
          raise ValueError(f"Invalid or duplicate numeric property on {entity_id!r}")
        values[name] = {"value": scene_number(float(reader.token())), "limit": scene_number(float(reader.token()))}
        order = reader.token()
      if order != "end_numeric":
        raise ValueError(f"Missing end_numeric on {entity_id!r}")
      numeric[component] = values
      order = reader.token()
    if order != "end_entity":
      raise ValueError(f"Missing end_entity on {entity_id!r}")
    entities[entity_id] = dict(id=entity_id, template=template, layer=layer,
                               active=active == "1", numeric=numeric, **coordinates)
    order = reader.token()
  if order != "end_scene" or reader.source[reader.offset:].strip():
    raise ValueError("Expected end_scene at the end of the file")
  return {"state": state, "entities": list(entities.values())}


def quote(value):
  if not isinstance(value, str) or "\0" in value:
    raise ValueError("Expected a scene string")
  return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def write_scene(document):
  lines = ["DOEVILLE_SCENE 1", "state " + quote(document["state"])]
  for entity in sorted(document["entities"], key=lambda item: item["id"]):
    if type(entity["active"]) is not bool:
      raise ValueError("Entity active state must be a boolean")
    identity = " ".join(quote(entity[key]) for key in ("id", "template", "layer"))
    position = " ".join(format(scene_number(entity[key]), ".9g") for key in "xyz")
    lines.append(f"entity {identity} {position} {int(entity['active'])}")
    for component, values in sorted(entity["numeric"].items()):
      lines.append("numeric " + quote(component))
      for name, number in sorted(values.items()):
        value = scene_number(number["value"])
        limit = scene_number(number["limit"])
        lines.append(f"value {quote(name)} {value:.9g} {limit:.9g}")
      lines.append("end_numeric")
    lines.append("end_entity")
  lines.append("end_scene")
  output = ("\n".join(lines) + "\n").encode("utf-8")
  read_scene(output)
  return output
