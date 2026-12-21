import unreal
RESULT = {'NaniteShapePreservation': [x for x in dir(unreal.NaniteShapePreservation) if x.isupper()],
          'NaniteFallbackTarget': [x for x in dir(unreal.NaniteFallbackTarget) if x.isupper()]}
