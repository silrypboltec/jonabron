module Main (main) where
import System.Environment (getArgs)
import System.Exit (exitFailure)
import System.IO (hPutStrLn, stderr)
import Text.Printf (printf)
import Text.Read (readMaybe)

calculateWeight :: Double -> Double -> Double
calculateWeight heightCm bmi = bmi * (heightCm / 100.0) ** 2

helpText :: String
helpText = unlines
    [ "Usage: bmical <heightInCm> <BMI>"
    , ""
    , "Calculates the weight (kg) of a person from their height and BMI."
    , ""
    , "Arguments:"
    , "  <heightInCm>  Height in cm (e.g. 187). A value in metres (e.g. 1.87) is converted to cm."
    , "  <BMI>         Body mass index (e.g. 22.5)"
    , ""
    , "Options:"
    , "  -h, --help    Show this help"
    , ""
    , "Example: bmical 187 22.5"
    ]

-- Accepts "1.87" or "1,87"; shortcut: values below 3 are treated as metres, nobody is under 3 cm.
parsePositive :: String -> Maybe Double
parsePositive s = case readMaybe (map (\c -> if c == ',' then '.' else c) s) of
    Just v | v > 0 -> Just v
    _ -> Nothing

toCm :: Double -> Double
toCm h = if h < 3 then h * 100 else h

die' :: String -> IO a
die' msg = hPutStrLn stderr msg >> hPutStrLn stderr "Try: bmical --help" >> exitFailure

main :: IO ()
main = do
    args <- getArgs
    case args of
      []                    -> putStr helpText
      [a] | a `elem` ["-h", "--help"] -> putStr helpText
      [h, b] -> case (parsePositive h, parsePositive b) of
          (Just height, Just bmi) ->
              printf "The weight is: %.2f kg\n" (calculateWeight (toCm height) bmi)
          (Nothing, _) -> die' $ "Not a valid height: " ++ h
          (_, Nothing) -> die' $ "Not a valid BMI: " ++ b
      _ -> die' "Expected exactly two arguments: <heightInCm> <BMI>"
