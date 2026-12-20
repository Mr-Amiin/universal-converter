# Bearings and Azimuths: How to Read and Convert Direction Angles

**SEO title:** Bearings and Azimuths: How to Read and Convert Direction Angles
**Meta description:** Learn how quadrant bearings and azimuths work, convert between them with clear formulas and examples, and understand true north, magnetic north and grid north.
**Proposed URL:** `/bearings-and-azimuths-info.html`

---

# Bearings and Azimuths: How to Read and Convert Direction Angles

When someone describes a direction as **N 30° E**, **S 45° W** or **210°**, they are expressing the orientation of a line using an angle and a reference direction. These notations are common in land surveying, construction, navigation and mapping.

Two important ways to express horizontal direction are **quadrant bearings** and **azimuths**. They describe the same kind of direction, but use different formats. A quadrant bearing identifies a north or south reference followed by an angle toward east or west. An azimuth expresses the direction as one angle around a complete circle.

Understanding the difference makes it easier to interpret survey records, read maps, check compass measurements and convert directional data correctly.

This guide uses the common surveying convention of quadrant bearings and north-referenced whole-circle azimuths. Other disciplines may use different bearing or azimuth conventions, so always check the reference system specified in your data.

## 1. What Is a Bearing?

In surveying, a **quadrant bearing** describes the horizontal direction of a line using an angle measured from either north or south toward east or west.

A quadrant bearing contains three parts:

1. A starting reference: north (N) or south (S).
2. An angle between 0° and 90°.
3. A direction: east (E) or west (W).

For example:

- **N 30° E** means 30 degrees east of north.
- **S 45° E** means 45 degrees east of south.
- **S 20° W** means 20 degrees west of south.
- **N 60° W** means 60 degrees west of north.

The letters matter because the same numerical angle can represent different directions in different quadrants.

A bearing of 30° alone is therefore incomplete when using quadrant notation. It needs the appropriate north/south and east/west references.

## 2. What Is an Azimuth?

An **azimuth** expresses a horizontal direction as an angle measured clockwise from a chosen reference direction.

In the north-referenced whole-circle convention used in this guide:

- North is 0°.
- East is 90°.
- South is 180°.
- West is 270°.

The angle completes one full revolution at 360°, which points in the same direction as 0°.

This gives a single numerical value for every horizontal direction. For example, an azimuth of 210° identifies a direction 30° west of south.

Azimuths are useful in surveying because they provide a consistent numerical direction for calculations involving survey lines, coordinate changes and traverse measurements.

**Important:** Not every technical document uses the same azimuth reference. Some systems reference angles from south, or use signed angles with a different range. Before converting values, confirm whether the azimuth is measured clockwise from north, from south, or from another stated reference.

## 3. Bearing vs Azimuth: What Is the Difference?

Both systems describe the direction of a horizontal line. The main difference is how the direction is written.

| Feature | Quadrant bearing | North-based azimuth |
|---|---|---|
| Format | N/S, angle, E/W | One numerical angle |
| Reference | North or south | North |
| Direction of measurement | Toward east or west | Clockwise |
| Angular range | 0° to 90° within a quadrant | 0° to 360° |
| Example | S 30° W | 210° |

Consider a line pointing southwest.

Its quadrant bearing is **S 30° W**, while its north-based azimuth is **210°**.

The two values describe the same direction. One uses a quadrant label and an angle; the other uses one clockwise angle from north.

## 4. How to Convert a Bearing to an Azimuth

To convert a quadrant bearing into a north-based azimuth, first identify its quadrant. Then apply the corresponding formula.

Let β represent the bearing angle.

| Quadrant | Bearing format | Bearing-to-azimuth formula |
|---|---|---|
| Northeast (NE) | N β° E | Azimuth = β |
| Southeast (SE) | S β° E | Azimuth = 180° − β |
| Southwest (SW) | S β° W | Azimuth = 180° + β |
| Northwest (NW) | N β° W | Azimuth = 360° − β |

### Example 1: Northeast bearing

Convert **N 30° E** to an azimuth.

The direction is in the northeast quadrant, so the azimuth equals the bearing angle.

Azimuth = 30°

**Result: 30°**

### Example 2: Southeast bearing

Convert **S 30° E** to an azimuth.

For the southeast quadrant:

Azimuth = 180° − β

Azimuth = 180° − 30°

**Result: 150°**

### Example 3: Southwest bearing

Convert **S 30° W** to an azimuth.

For the southwest quadrant:

Azimuth = 180° + β

Azimuth = 180° + 30°

**Result: 210°**

### Example 4: Northwest bearing

Convert **N 30° W** to an azimuth.

For the northwest quadrant:

Azimuth = 360° − β

Azimuth = 360° − 30°

**Result: 330°**

### Summary of the four conversions

| Quadrant bearing | Azimuth |
|---|---:|
| N 30° E | 30° |
| S 30° E | 150° |
| S 30° W | 210° |
| N 30° W | 330° |

The easiest way to avoid choosing the wrong formula is to sketch a compass with north at the top, east on the right, south at the bottom and west on the left.

## 5. How to Convert an Azimuth to a Bearing

To convert an azimuth into a quadrant bearing, first determine which quadrant contains the azimuth. Then calculate the angle measured from the nearest north or south reference.

For a north-based azimuth A:

| Azimuth range | Quadrant bearing | Formula |
|---|---|---|
| 0° to 90° | NE | N A° E |
| 90° to 180° | SE | S (180° − A) E |
| 180° to 270° | SW | S (A − 180°) W |
| 270° to 360° | NW | N (360° − A) W |

The cardinal directions at the boundaries are handled separately:

- 0° or 360° = due north.
- 90° = due east.
- 180° = due south.
- 270° = due west.

These exact directions are not strictly inside any quadrant.

### Example 1: Convert 45° to a bearing

Since 45° is between 0° and 90°, the direction is northeast.

Bearing = N 45° E

### Example 2: Convert 120° to a bearing

Since 120° is between 90° and 180°, use the southeast formula.

Bearing angle = 180° − 120°

Bearing angle = 60°

**Result: S 60° E**

### Example 3: Convert 225° to a bearing

Since 225° is between 180° and 270°, use the southwest formula.

Bearing angle = 225° − 180°

Bearing angle = 45°

**Result: S 45° W**

### Example 4: Convert 315° to a bearing

Since 315° is between 270° and 360°, use the northwest formula.

Bearing angle = 360° − 315°

Bearing angle = 45°

**Result: N 45° W**

## 6. What Is a Back Bearing or Back Azimuth?

A line between two points can be described in either direction. The direction from point A to point B is the forward direction. The direction from B back to A is the reverse direction.

In surveying, the reverse direction is commonly called a **back bearing** or **back azimuth**, depending on the notation.

For a quadrant bearing, reverse the direction by changing both compass letters:

- N becomes S.
- S becomes N.
- E becomes W.
- W becomes E.

The numerical angle stays the same.

For example:

- Forward bearing: N 30° E
- Back bearing: S 30° W

For a north-based azimuth, add or subtract 180°:

- If the azimuth is less than 180°, add 180°.
- If it is 180° or greater, subtract 180°.

For example:

Forward azimuth = 70°

Back azimuth = 70° + 180°

**Result: 250°**

The reverse azimuth points in exactly the opposite direction.

For normalized azimuths, the same operation can be written as:

**Back azimuth = (Azimuth + 180°) mod 360°**

## 7. Degrees, Minutes and Seconds in Bearings

Surveying measurements are often written in degrees, minutes and seconds (DMS), especially when precise angular measurements are recorded.

One degree contains 60 minutes, and one minute contains 60 seconds:

- 1° = 60′
- 1′ = 60″
- 1° = 3,600″

A direction may therefore be written as **N 25° 15′ 30″ E** instead of using decimal degrees.

### Convert degrees, minutes and seconds to decimal degrees

Use this formula:

**Decimal degrees = degrees + (minutes ÷ 60) + (seconds ÷ 3,600)**

For example, convert 123° 15′ 30″ into decimal degrees.

Decimal degrees = 123 + (15 ÷ 60) + (30 ÷ 3,600)

Decimal degrees = 123 + 0.25 + 0.008333333…

**Result: 123.258333° (approximately)**

For a quadrant bearing, keep the N/S and E/W labels when converting the angle. Converting the numerical angle does not change its reference direction or quadrant.

### Convert decimal degrees to degrees, minutes and seconds

To convert 123.258333…° back into DMS:

1. The whole-number part is 123°.
2. Multiply the decimal remainder, 0.258333…, by 60 to get 15.5 minutes.
3. The whole-number part is 15′.
4. Multiply the remaining 0.5 minute by 60 to get 30 seconds.

**Result: 123° 15′ 30″**

Keep sufficient precision during intermediate calculations. Rounding too early can introduce small errors in survey work.

## 8. True North, Magnetic North and Grid North

Converting a bearing to an azimuth is only part of interpreting directional data. You also need to know which north reference was used.

There are three important references in mapping and surveying.

### True north

True north, also called geographic north, is the direction toward the geographic North Pole along the local meridian.

It is commonly used in geographic and geodetic references.

### Magnetic north

Magnetic north is the direction indicated by the horizontal component of Earth's magnetic field at a location. A magnetic compass responds to this field rather than pointing directly toward geographic north.

The angular difference between magnetic north and true north is called **magnetic declination**.

Declination changes with geographic location and over time. A compass reading or magnetic direction taken at one place or date may therefore need correction before it can be compared with a true-north direction.

### Grid north

Grid north is the north direction of a map's projected coordinate grid.

A map projection represents the curved surface of the Earth on a flat map. Because of that projection, grid north and true north do not necessarily point in exactly the same direction.

The difference is related to grid convergence and depends on the projection and location.

### Why the north reference matters

A direction recorded relative to magnetic north should not automatically be treated as a true-north azimuth. Likewise, a grid azimuth should not automatically be compared with a true azimuth.

Always record the reference direction alongside the angle.

## 9. Converting Magnetic Directions to True Directions

When a direction is measured from magnetic north, magnetic declination may be used to calculate the corresponding true direction.

Using the convention in which east declination is positive and west declination is negative:

**True azimuth = Magnetic azimuth + Magnetic declination**

For example, assume a magnetic azimuth of 70° and an east declination of 8°.

True azimuth = 70° + 8°

**Result: 78°**

Now assume the same magnetic azimuth but a west declination of 8°. West declination is negative under this convention.

True azimuth = 70° + (−8°)

**Result: 62°**

Normalize the result to the required 0°–360° range if the calculation crosses the circle boundary.

These are illustrative calculations, not current declination values for a particular location. For actual navigation or survey work, obtain the declination for the measurement location and date from an appropriate geomagnetic source.

Do not apply magnetic declination as a substitute for grid convergence. They describe different differences between reference directions.

## 10. Common Mistakes When Working with Bearings and Azimuths

Several mistakes can lead to an incorrect direction even when the arithmetic appears correct.

**Using the wrong quadrant formula.** A southeast bearing uses 180° minus the bearing angle, while a southwest bearing uses 180° plus the bearing angle. Identify the quadrant before calculating.

**Forgetting the compass letters.** A quadrant bearing is not just a number. The N/S and E/W labels establish the direction.

**Treating 360° as a different direction from 0°.** Both indicate north in the north-based whole-circle convention. Some data systems may display 360°, while others normalize it to 0°.

**Mixing different north references.** A magnetic azimuth, grid azimuth and true azimuth are not automatically interchangeable.

**Rounding too early.** Keep adequate precision through the calculations and round the final result to the precision required by the application.

**Assuming every document uses north-based azimuths.** Check the definition and measurement convention in the survey instructions, map legend, instrument settings or data specification.

## 11. Where Are Bearings and Azimuths Used?

Bearings and azimuths are used wherever a horizontal direction must be measured, recorded, communicated or calculated.

Common applications include:

- **Land surveying:** Describing the directions of property boundaries, traverse lines and survey stations.
- **Construction:** Setting out road alignments, building positions and site boundaries.
- **Mapping and GIS:** Recording directional measurements and interpreting projected coordinate systems.
- **Navigation:** Describing directions relative to compass or geographic references.
- **Engineering:** Defining the orientation of lines, structures and components in a horizontal plane.

The correct notation depends on the discipline and the reference system used. A value should always be interpreted with its measurement convention, not just its numerical angle.

## 12. Frequently Asked Questions

### Are bearings and azimuths the same?

They describe the same kind of horizontal direction, but their formats differ. In surveying, a quadrant bearing uses N or S, an angle, and E or W. A north-based whole-circle azimuth uses a clockwise angle from north.

### Is an azimuth measured clockwise or anticlockwise?

In the north-based whole-circle convention used in this guide, an azimuth is measured clockwise from north. However, other technical conventions exist, so confirm the reference in the relevant documentation.

### What is the azimuth of east?

East has a north-based azimuth of 90°.

### What is the azimuth of south?

South has a north-based azimuth of 180°.

### What is the azimuth of west?

West has a north-based azimuth of 270°.

### Can an azimuth be greater than 360°?

A raw angle may contain more than one complete rotation, but it can be normalized to a single-circle azimuth. For example, 390° is equivalent to 30° because 390° − 360° = 30°.

### What is the difference between a back bearing and a back azimuth?

A back bearing reverses a quadrant bearing by changing the north/south and east/west letters. A back azimuth reverses a whole-circle azimuth by adding or subtracting 180°.

### Does magnetic north always match true north?

No. The difference is magnetic declination, which varies with location and time.

### How can I convert degrees, minutes and seconds to decimal degrees?

Add the degrees to the minutes divided by 60 and the seconds divided by 3,600.

## Conclusion

Bearings and azimuths provide two useful ways to describe horizontal directions. Quadrant bearings use north or south as the starting reference and measure toward east or west, while north-based azimuths use one clockwise angle around a complete circle.

To convert between them correctly, identify the quadrant, apply the appropriate formula and keep the north reference consistent. For real surveying and navigation work, also distinguish true north, magnetic north and grid north.

For general angle-unit conversions, use the [Universal Converter Angle Converter](/angle/). It supports degrees, radians, gradians, turns, arcminutes, arcseconds, milliradians and full circles.

---

## References and Further Reading

1. [U.S. Army — Construction Surveying, TM 3-34.55 (2012)](https://rdl.train.army.mil/catalog-ws/view/100.ATSC/236ABB53-48C1-4D35-A64A-686BEBF4FB45-1344365685655/tm3_34x55.pdf#page=104). See the section on the relationship between bearings and azimuths, including quadrant conversion rules.
2. [U.S. Geological Survey — What do the different north arrows on a USGS topographic map mean?](https://www.usgs.gov/faqs/what-do-different-north-arrows-a-usgs-topographic-map-mean). Explains true north, magnetic north and grid north.
3. [NOAA National Centers for Environmental Information — Magnetic Declination](https://www.ncei.noaa.gov/products/magnetic-declination). Explains declination, its sign convention and correction of magnetic bearings to true bearings.
4. [U.S. Geological Survey — Heat Capacity Mapping Mission Digital Source Data Dictionary](https://www.usgs.gov/centers/eros/science/heat-capacity-mapping-mission-digital-source-data-dictionary). Provides an example of a north-based azimuth convention, with north at 0°, east at 90°, south at 180° and west at 270°.

*Technical note: This article explains common surveying quadrant-bearing and north-referenced whole-circle azimuth conventions. Readers should follow the definitions and reference system specified by their own survey, navigation or mapping documentation.*
